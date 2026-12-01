"""The enrichment worker: process pending points (describe images, re-embed), with
retry/backoff, a cross-process lock and a pass/loop driver."""
from __future__ import annotations

import asyncio
import time
from contextlib import suppress
from typing import Any

import httpx
from fastapi import FastAPI, HTTPException
from qdrant_client.http import models as qm

from ..config import (
    ENRICH_BATCH,
    ENRICH_ERROR_PAUSE,
    ENRICH_IDLE_SECONDS,
    ENRICH_LOCK_FILE,
    ENRICH_MAINTENANCE_SECONDS,
    ENRICH_MAX_ATTEMPTS,
    ENRICH_VERSION,
)
from ..logs import _short, log
from ..store import _user_collections, qdrant
from ..upstream import embed_text
from .errors import RETRYABLE, PermanentError, TransientError
from .maintenance import maintain_collection
from .markup import build_embedding_text
from .vision import describe_url


_lock_handle: Any = None


def _acquire_worker_lock() -> bool:
    """One worker per host, even with several uvicorn processes."""
    global _lock_handle
    try:
        import fcntl
    except ImportError:  # not POSIX: no cross-process guard
        return True
    handle = open(ENRICH_LOCK_FILE, "w")
    try:
        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        handle.close()
        return False
    _lock_handle = handle  # keep open for the life of the process
    return True


def _backoff(attempts: int) -> float:
    return float(min(3600, 60 * 2 ** max(0, attempts - 1)))


async def wait_for_llm_idle(app: FastAPI, max_wait: float = 120.0) -> None:
    """Let interactive /summarize calls go first (same LLM server, usually one slot)."""
    waited = 0.0
    while app.state.llm_busy > 0 and waited < max_wait:
        await asyncio.sleep(1.0)
        waited += 1.0


async def finish_point(
    app: FastAPI, collection_name: str, point: Any, images: list[dict[str, Any]], *, reembed: bool = True
) -> None:
    payload = point.payload or {}
    described = any(i.get("description") for i in images)
    reembedded = False

    if described and reembed:
        current = await qdrant.retrieve(
            collection_name=collection_name, ids=[point.id], with_payload=["text_hash"], with_vectors=False
        )
        if not current:
            log.info("Enrichment of %s/%s skipped: factoid was deleted meanwhile", collection_name, point.id)
            return  # deleted while we were busy
        wanted = payload.get("text_hash")
        if wanted and (current[0].payload or {}).get("text_hash") != wanted:
            log.info("Enrichment of %s/%s skipped: factoid was edited meanwhile", collection_name, point.id)
            return  # edited while we were busy; the next pass sees the new data

        try:
            vector = await embed_text(
                app.state.http, build_embedding_text(str(payload.get("text", "")), images)
            )
        except HTTPException as exc:
            raise TransientError(str(exc.detail)) from exc
        await qdrant.update_vectors(
            collection_name=collection_name,
            points=[qm.PointVectors(id=point.id, vector=vector)],
        )
        reembedded = True

    await qdrant.set_payload(
        collection_name=collection_name,
        payload={
            "images": images,
            "enrich_state": "done" if reembedded else "failed",
            "enrich_version": ENRICH_VERSION,
            "enrich_attempts": 0,
            "enrich_error": None,
        },
        points=[point.id],
    )

    n_described = sum(1 for i in images if i.get("description"))
    n_errors = sum(1 for i in images if i.get("error"))
    if reembedded:
        log.info(
            "Enrichment of %s/%s done: %d/%d image(s) described, %d unusable, re-embedded",
            collection_name,
            point.id,
            n_described,
            len(images),
            n_errors,
        )
    else:
        log.warning(
            "Enrichment of %s/%s marked failed: %d/%d image(s) described, %d unusable, not re-embedded",
            collection_name,
            point.id,
            n_described,
            len(images),
            n_errors,
        )


async def process_point(app: FastAPI, collection_name: str, point: Any) -> bool:
    """Describe a point's images and re-embed it. Returns True if a retryable error occurred."""
    payload = point.payload or {}
    images = [dict(i) for i in payload.get("images") or [] if isinstance(i, dict) and i.get("url")]
    attempts = int(payload.get("enrich_attempts") or 0)

    todo = sum(1 for i in images if not i.get("description") and not i.get("error"))
    log.info(
        "Enriching %s/%s: %d image(s) to describe (attempt %d)", collection_name, point.id, todo, attempts + 1
    )

    try:
        for img in images:
            if img.get("description") or img.get("error"):
                continue
            await wait_for_llm_idle(app)
            try:
                img["description"] = await describe_url(app, img["url"], str(img.get("alt") or ""))
            except PermanentError as exc:
                img["error"] = str(exc)[:200]
                log.warning("Image %s cannot be described: %s", _short(img["url"]), exc)
        # Keep progress now, so a failing embedding step doesn't cost another vision call.
        await qdrant.set_payload(collection_name=collection_name, payload={"images": images}, points=[point.id])
        await finish_point(app, collection_name, point, images)
        return False
    except RETRYABLE as exc:
        error = exc

    attempts += 1
    log.warning("Enrichment of %s/%s failed (attempt %d): %s", collection_name, point.id, attempts, error)
    if attempts < ENRICH_MAX_ATTEMPTS:
        await qdrant.set_payload(
            collection_name=collection_name,
            payload={
                "images": images,
                "enrich_attempts": attempts,
                "next_attempt_at": time.time() + _backoff(attempts),
                "enrich_error": str(error)[:200],
            },
            points=[point.id],
        )
        log.info("Enrichment of %s/%s will be retried in %.0fs", collection_name, point.id, _backoff(attempts))
        return True

    log.error("Enrichment of %s/%s: giving up after %d attempts", collection_name, point.id, attempts)
    for img in images:  # give up: use whatever descriptions we have
        if not img.get("description") and not img.get("error"):
            img["error"] = f"gave up: {error}"[:200]
    try:
        await finish_point(app, collection_name, point, images)
    except RETRYABLE:
        await finish_point(app, collection_name, point, images, reembed=False)
    return True


def _pending_filter(now: float) -> Any:
    return qm.Filter(
        must=[
            qm.FieldCondition(key="enrich_state", match=qm.MatchValue(value="pending")),
            qm.FieldCondition(key="next_attempt_at", range=qm.Range(lte=now)),
        ]
    )


async def enrich_pass(app: FastAPI) -> tuple[bool, bool]:
    """One sweep over all user collections. Returns (did_work, had_retryable_error)."""
    now = time.time()
    maintenance = now >= app.state.enrich_next_maintenance
    if maintenance:
        app.state.enrich_next_maintenance = now + ENRICH_MAINTENANCE_SECONDS

    worked = False
    for name in await _user_collections():
        if maintenance:
            try:
                await maintain_collection(name)
            except Exception:
                log.exception("Enrichment maintenance failed for %s", name)

        points, _next = await qdrant.scroll(
            collection_name=name,
            scroll_filter=_pending_filter(time.time()),
            limit=ENRICH_BATCH,
            with_payload=True,
            with_vectors=False,
        )
        if points:
            log.info("Found %d pending factoid(s) in %s", len(points), name)
        for point in points:
            worked = True
            try:
                if await process_point(app, name, point):
                    return worked, True  # a service looks unhealthy: pause the whole worker
            except Exception as exc:
                log.exception("Unexpected enrichment error for %s/%s", name, point.id)
                with suppress(Exception):  # park it so it can't spin the worker
                    await qdrant.set_payload(
                        collection_name=name,
                        payload={"next_attempt_at": time.time() + 3600, "enrich_error": f"unexpected: {exc}"[:200]},
                        points=[point.id],
                    )
    return worked, False


async def enrich_loop(app: FastAPI) -> None:
    # Dedicated client for untrusted URLs: no proxies from the environment, no redirects,
    # no keep-alive (connections are pinned to one validated IP each).
    async with httpx.AsyncClient(
        follow_redirects=False,
        trust_env=False,
        limits=httpx.Limits(max_keepalive_connections=0),
        timeout=httpx.Timeout(connect=10.0, read=20.0, write=10.0, pool=10.0),
    ) as fetch_client:
        app.state.fetch_client = fetch_client
        await asyncio.sleep(5.0)  # let the app finish starting
        log.info("Image enrichment loop running (first sweep starting)")

        while True:
            worked = retryable_error = False
            try:
                worked, retryable_error = await enrich_pass(app)
            except Exception:
                log.exception("Enrichment pass failed")
                retryable_error = True

            if retryable_error:
                log.warning("Enrichment paused for %.0fs after an error", ENRICH_ERROR_PAUSE)
                await asyncio.sleep(ENRICH_ERROR_PAUSE)
                continue
            if worked:
                continue  # there may be more due right now
            with suppress(asyncio.TimeoutError):
                await asyncio.wait_for(app.state.enrich_wake.wait(), timeout=ENRICH_IDLE_SECONDS)
            app.state.enrich_wake.clear()
