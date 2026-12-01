"""The Qdrant side: the shared client, per-user collection naming, collection
creation, payload indexes and Qdrant-error translation."""
from __future__ import annotations

import re
from contextlib import contextmanager
from typing import Iterator

from fastapi import HTTPException
from qdrant_client import AsyncQdrantClient
from qdrant_client.http import models as qm
from qdrant_client.http.exceptions import ResponseHandlingException, UnexpectedResponse

from .config import ENRICH_ENABLED, QDRANT_API_KEY, QDRANT_COLLECTION, QDRANT_URL
from .logs import log


qdrant = AsyncQdrantClient(url=QDRANT_URL, api_key=QDRANT_API_KEY)


def _sanitize_collection_suffix(value: str) -> str:
    value = value.strip().lower()
    value = re.sub(r"[^a-z0-9_-]+", "_", value)
    value = re.sub(r"_+", "_", value).strip("_")
    if not value:
        raise HTTPException(status_code=401, detail="Missing or invalid logged-in user")
    return value


def _collection_name(username: str) -> str:
    # Naming scheme unchanged on purpose (existing data lives in these collections).
    return f"{QDRANT_COLLECTION}_{_sanitize_collection_suffix(username)}"


@contextmanager
def qdrant_errors() -> Iterator[None]:
    """Translate Qdrant failures into clean HTTP errors (details go to the log)."""
    try:
        yield
    except ResponseHandlingException as exc:  # connection problems, timeouts
        log.exception("Qdrant unreachable")
        raise HTTPException(status_code=503, detail="Vector database unavailable") from exc
    except UnexpectedResponse as exc:
        log.error("Qdrant error %s: %s", exc.status_code, str(exc.content)[:500])
        raise HTTPException(status_code=502, detail="Vector database error") from exc


_indexed_collections: set[str] = set()


async def ensure_enrich_indexes(collection_name: str) -> None:
    """Payload indexes make the 'pending' scans cheap. Idempotent; best effort."""
    if collection_name in _indexed_collections:
        return
    for field, schema in (
        ("enrich_state", qm.PayloadSchemaType.KEYWORD),
        ("enrich_version", qm.PayloadSchemaType.KEYWORD),
        ("next_attempt_at", qm.PayloadSchemaType.FLOAT),
    ):
        try:
            await qdrant.create_payload_index(
                collection_name=collection_name, field_name=field, field_schema=schema
            )
        except UnexpectedResponse as exc:
            log.warning("Could not create payload index %s on %s: %s", field, collection_name, exc)
            return
    _indexed_collections.add(collection_name)


async def ensure_collection(vector_size: int, collection_name: str) -> None:
    """Create the collection on first use. Safe against concurrent first writes."""
    if await qdrant.collection_exists(collection_name):
        return
    try:
        await qdrant.create_collection(
            collection_name=collection_name,
            vectors_config=qm.VectorParams(size=vector_size, distance=qm.Distance.COSINE),
        )
        if ENRICH_ENABLED:
            await ensure_enrich_indexes(collection_name)
    except UnexpectedResponse as exc:
        # Another request may have created it between our check and the create call.
        if exc.status_code == 409 or await qdrant.collection_exists(collection_name):
            return
        raise


async def _user_collections() -> list[str]:
    prefix = f"{QDRANT_COLLECTION}_"
    names: dict[str, None] = {}  # ordered set of real collection names
    for c in (await qdrant.get_collections()).collections:
        if c.name.startswith(prefix):
            names[c.name] = None
    for a in (await qdrant.get_aliases()).aliases:
        if a.alias_name.startswith(prefix):
            names[a.collection_name] = None
    return list(names)
