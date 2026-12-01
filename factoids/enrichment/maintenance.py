"""Per-collection upkeep: payload indexes, backfill of factoids that predate the
feature, and re-queueing after an ENRICH_VERSION bump."""
from __future__ import annotations

from qdrant_client.http import models as qm

from ..config import ENRICH_BACKFILL, ENRICH_VERSION
from ..logs import log
from ..store import ensure_enrich_indexes, qdrant
from .markup import extract_images, pending_payload


async def maintain_collection(collection_name: str) -> None:
    """Index setup, backfill of pre-existing points, and re-queue after an ENRICH_VERSION bump."""
    await ensure_enrich_indexes(collection_name)
    backfilled = requeued = 0

    if ENRICH_BACKFILL:
        no_state = qm.Filter(must=[qm.IsEmptyCondition(is_empty=qm.PayloadField(key="enrich_state"))])
        for _ in range(10_000):  # processed points drop out of the filter, so this terminates
            points, _next = await qdrant.scroll(
                collection_name=collection_name,
                scroll_filter=no_state,
                limit=200,
                with_payload=["text"],
                with_vectors=False,
            )
            if not points:
                break
            plain_ids = []
            for point in points:
                text = str((point.payload or {}).get("text", ""))
                images = extract_images(text)
                if images:
                    await qdrant.set_payload(
                        collection_name=collection_name,
                        payload=pending_payload(text, images),
                        points=[point.id],
                    )
                    backfilled += 1
                else:
                    plain_ids.append(point.id)
            if plain_ids:
                await qdrant.set_payload(
                    collection_name=collection_name,
                    payload={"enrich_state": "none", "enrich_version": ENRICH_VERSION},
                    points=plain_ids,
                )

    stale = qm.Filter(
        must=[qm.FieldCondition(key="enrich_state", match=qm.MatchAny(any=["done", "failed"]))],
        must_not=[qm.FieldCondition(key="enrich_version", match=qm.MatchValue(value=ENRICH_VERSION))],
    )
    for _ in range(10_000):
        points, _next = await qdrant.scroll(
            collection_name=collection_name,
            scroll_filter=stale,
            limit=100,
            with_payload=["images"],
            with_vectors=False,
        )
        if not points:
            break
        for point in points:
            images = [
                {"url": i["url"], "alt": i.get("alt", "")}
                for i in (point.payload or {}).get("images") or []
                if isinstance(i, dict) and i.get("url")
            ]
            await qdrant.set_payload(
                collection_name=collection_name,
                payload={
                    "images": images,
                    "enrich_state": "pending",
                    "enrich_version": ENRICH_VERSION,
                    "enrich_attempts": 0,
                    "next_attempt_at": 0.0,
                    "enrich_error": None,
                },
                points=[point.id],
            )
            requeued += 1

    if backfilled or requeued:
        log.info(
            "Enrichment maintenance on %s: %d factoid(s) with images queued from backfill, "
            "%d re-queued for version %s",
            collection_name,
            backfilled,
            requeued,
            ENRICH_VERSION,
        )
