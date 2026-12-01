"""HTTP routes. (Registered on a router that app.py includes.)"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.responses import FileResponse, JSONResponse
from qdrant_client.http import models as qm

from .auth import current_username
from .config import ENRICH_ENABLED, ENRICH_VERSION, MAX_QUERY_CHARS, MAX_SEARCH_OFFSET, STATIC_DIR
from .enrichment.markup import extract_images, pending_payload
from .models import FactoidAnswerIn, FactoidAnswerOut, FactoidCreate, FactoidOut, SearchOut
from .store import _collection_name, ensure_collection, qdrant, qdrant_errors
from .summarize import generate_answer
from .upstream import embed_text

router = APIRouter()


@router.post("/summarize", response_model=FactoidAnswerOut)
async def summarize(
    payload: FactoidAnswerIn,
    request: Request,
    username: str = Depends(current_username),
) -> FactoidAnswerOut:
    collection_name = _collection_name(username)
    requested_ids = list(dict.fromkeys(str(x) for x in payload.ids))  # de-duplicated, order kept

    with qdrant_errors():
        if not await qdrant.collection_exists(collection_name):
            return FactoidAnswerOut(answer="I do not have any factoids stored for this user.")

        points = await qdrant.retrieve(
            collection_name=collection_name,
            ids=requested_ids,
            with_payload=True,
            with_vectors=False,
        )

    by_id = {str(point.id): point for point in points}

    used_factoids: list[FactoidOut] = []
    images_by_id: dict[str, list[dict[str, Any]]] = {}
    for factoid_id in requested_ids:
        point = by_id.get(factoid_id)
        if point is None:
            continue
        data = point.payload or {}
        used_factoids.append(
            FactoidOut(
                id=str(point.id),
                text=str(data.get("text", "")),
                created_at=data.get("created_at"),
            )
        )
        images = data.get("images")
        if isinstance(images, list):
            images_by_id[str(point.id)] = [i for i in images if isinstance(i, dict)]

    if not used_factoids:
        return FactoidAnswerOut(answer="None of the selected factoids could be found.")

    request.app.state.llm_busy += 1
    try:
        answer = await generate_answer(
            request.app.state.http, username, payload.query, used_factoids, images_by_id
        )
    finally:
        request.app.state.llm_busy -= 1
    return FactoidAnswerOut(answer=answer)


@router.post("/factoids", response_model=FactoidOut)
async def add_factoid(
    payload: FactoidCreate,
    request: Request,
    username: str = Depends(current_username),
) -> FactoidOut:
    collection_name = _collection_name(username)
    vector = await embed_text(request.app.state.http, payload.text)

    point_id = str(uuid.uuid4())
    created_at = datetime.now(timezone.utc).isoformat()

    point_payload: dict[str, Any] = {"text": payload.text, "created_at": created_at}
    images: list[dict[str, str]] = []
    if ENRICH_ENABLED:
        images = extract_images(payload.text)
        if images:
            point_payload.update(pending_payload(payload.text, images))
        else:
            point_payload.update({"enrich_state": "none", "enrich_version": ENRICH_VERSION})

    with qdrant_errors():
        await ensure_collection(len(vector), collection_name)
        await qdrant.upsert(
            collection_name=collection_name,
            points=[
                qm.PointStruct(
                    id=point_id,
                    vector=vector,
                    payload=point_payload,
                )
            ],
        )

    if images:
        request.app.state.enrich_wake.set()  # nudge the worker (it also polls)

    return FactoidOut(id=point_id, text=payload.text, created_at=created_at)


@router.get("/factoids/search", response_model=SearchOut)
async def search_factoids(
    request: Request,
    query: str = Query(min_length=1, max_length=MAX_QUERY_CHARS),
    limit: int = Query(default=10, ge=1, le=100),
    offset: int = Query(default=0, ge=0, le=MAX_SEARCH_OFFSET, description="Number of top results to skip (paging)"),
    username: str = Depends(current_username),
) -> SearchOut:
    collection_name = _collection_name(username)

    # Reads must not create collections: return early if the user has none yet.
    with qdrant_errors():
        if not await qdrant.collection_exists(collection_name):
            return SearchOut(query=query, limit=limit, offset=offset, results=[])

    vector = await embed_text(request.app.state.http, query)

    with qdrant_errors():
        hits = (
            await qdrant.query_points(
                collection_name=collection_name,
                query=vector,
                limit=limit,
                offset=offset,
                with_payload=True,
                with_vectors=False,
            )
        ).points

    results: list[FactoidOut] = []
    for hit in hits:
        data = hit.payload or {}
        results.append(
            FactoidOut(
                id=str(hit.id),
                text=str(data.get("text", "")),
                score=float(hit.score) if hit.score is not None else None,
                created_at=data.get("created_at"),
            )
        )

    return SearchOut(query=query, limit=limit, offset=offset, results=results)


@router.get("/factoids", response_model=list[FactoidOut])
async def list_factoids(
    response: Response,
    limit: int = Query(default=100, ge=1, le=1000),
    offset: Optional[UUID] = Query(default=None, description="Pass the previous X-Next-Offset value"),
    username: str = Depends(current_username),
) -> list[FactoidOut]:
    """Return stored factoids (plain retrieval, not a vector search).

    The response body is still a plain list. If more factoids exist, the
    response carries an ``X-Next-Offset`` header; pass its value as ``offset``
    to fetch the next page. Order is by point id (not by date).
    """
    collection_name = _collection_name(username)

    with qdrant_errors():
        if not await qdrant.collection_exists(collection_name):
            return []

        points, next_offset = await qdrant.scroll(
            collection_name=collection_name,
            limit=limit,
            offset=str(offset) if offset else None,
            with_payload=True,
            with_vectors=False,
        )

    if next_offset is not None:
        response.headers["X-Next-Offset"] = str(next_offset)

    return [
        FactoidOut(
            id=str(point.id),
            text=str((point.payload or {}).get("text", "")),
            created_at=(point.payload or {}).get("created_at"),
        )
        for point in points
    ]


@router.delete("/factoids/{factoid_id}", status_code=204, response_class=Response)
async def delete_factoid(factoid_id: UUID, username: str = Depends(current_username)) -> Response:
    collection_name = _collection_name(username)

    with qdrant_errors():
        if await qdrant.collection_exists(collection_name):
            await qdrant.delete(
                collection_name=collection_name,
                points_selector=qm.PointIdsList(points=[str(factoid_id)]),
            )

    return Response(status_code=204)


@router.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/")
async def root():
    index = STATIC_DIR / "index.html"
    if index.exists():
        return FileResponse(index)
    return JSONResponse(
        {
            "service": "Factoids API",
            "docs": "/docs",
            "static": "/static",
        }
    )
