"""Builds the FastAPI app: lifespan (shared HTTP client, enrichment worker), the
/static mount and the routes."""
from __future__ import annotations

import asyncio
import os
from contextlib import asynccontextmanager, suppress
from typing import Optional

import httpx
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from .config import (
    ENRICH_BACKFILL,
    ENRICH_BATCH,
    ENRICH_ENABLED,
    ENRICH_IDLE_SECONDS,
    ENRICH_LOCK_FILE,
    ENRICH_VERSION,
    STATIC_DIR,
)
from .enrichment.worker import _acquire_worker_lock, enrich_loop
from .logs import log
from .routes import router
from .store import qdrant


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.http = httpx.AsyncClient()  # shared client for embeddings + LLM
    app.state.llm_busy = 0  # in-flight /summarize calls (the worker yields to them)
    app.state.enrich_wake = asyncio.Event()
    app.state.enrich_next_maintenance = 0.0
    app.state.describe_cache = {}

    worker: Optional[asyncio.Task] = None
    if not ENRICH_ENABLED:
        log.info("Image enrichment disabled (ENRICH_ENABLED=0)")
    elif not _acquire_worker_lock():
        log.info(
            "Image enrichment worker not started in this process (pid %d): "
            "another process holds %s and runs it (its log lines come from that process)",
            os.getpid(),
            ENRICH_LOCK_FILE,
        )
    else:
        worker = asyncio.create_task(enrich_loop(app), name="factoid-image-enrichment")
        log.info(
            "Image enrichment worker started (pid %d, version %s, backfill=%s, batch=%d, idle=%.0fs)",
            os.getpid(),
            ENRICH_VERSION,
            ENRICH_BACKFILL,
            ENRICH_BATCH,
            ENRICH_IDLE_SECONDS,
        )
    try:
        yield
    finally:
        if worker is not None:
            worker.cancel()
            with suppress(asyncio.CancelledError):
                await worker
        await app.state.http.aclose()
        await qdrant.close()


app = FastAPI(title="Factoids API", version="1.2.0", lifespan=lifespan)

# Create the directory *before* mounting, so /static works on a fresh install.
STATIC_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

app.include_router(router)
