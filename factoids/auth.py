"""Who is calling: the proxy-secret check and the logged-in user header."""
from __future__ import annotations

import hmac

from fastapi import HTTPException, Request

from .config import PROXY_SHARED_SECRET


def current_username(request: Request) -> str:
    """FastAPI dependency: the logged-in user as set by the auth proxy."""
    if PROXY_SHARED_SECRET:
        supplied = request.headers.get("x-proxy-secret", "")
        if not hmac.compare_digest(supplied.encode(), PROXY_SHARED_SECRET.encode()):
            raise HTTPException(status_code=401, detail="Invalid proxy credentials")

    username = request.headers.get("x-remote-user", "").strip()
    if not username:
        raise HTTPException(status_code=401, detail="Missing logged-in user header")
    return username
