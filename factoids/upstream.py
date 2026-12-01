"""Calls to the other services: a JSON-POST helper and the embeddings client."""
from __future__ import annotations

from typing import Any, Optional

import httpx
from fastapi import HTTPException

from .config import EMBEDDINGS_MODEL, EMBEDDINGS_URL
from .logs import log


async def _post_json(
    client: httpx.AsyncClient,
    url: str,
    *,
    service: str,
    json: dict[str, Any],
    headers: Optional[dict[str, str]] = None,
    timeout: float,
) -> Any:
    try:
        response = await client.post(url, json=json, headers=headers, timeout=timeout)
    except httpx.HTTPError as exc:
        log.exception("%s request failed", service)
        raise HTTPException(status_code=502, detail=f"{service} service unreachable") from exc

    if response.status_code >= 400:
        log.error("%s error %s: %s", service, response.status_code, response.text[:500])
        raise HTTPException(status_code=502, detail=f"{service} service error")

    try:
        return response.json()
    except ValueError as exc:
        log.error("%s returned invalid JSON: %s", service, response.text[:500])
        raise HTTPException(status_code=502, detail=f"{service} service returned invalid JSON") from exc


async def embed_text(client: httpx.AsyncClient, text: str) -> list[float]:
    """Call the external embeddings service and return a single embedding vector."""
    payload: dict[str, Any] = {"input": text}
    if EMBEDDINGS_MODEL:
        payload["model"] = EMBEDDINGS_MODEL

    data = await _post_json(client, EMBEDDINGS_URL, service="Embeddings", json=payload, timeout=60.0)

    try:
        embedding = data["data"][0]["embedding"]
    except (KeyError, IndexError, TypeError) as exc:
        log.error("Unexpected embeddings response shape: %s", str(data)[:500])
        raise HTTPException(status_code=502, detail="Unexpected embeddings response") from exc

    if not isinstance(embedding, list) or not embedding:
        raise HTTPException(status_code=502, detail="Embeddings service returned an empty vector")

    return [float(x) for x in embedding]
