"""Factoids API entrypoint.

The code lives in the ``factoids`` package next to this file; this module only
exposes ``app`` so the existing run command keeps working.
"""

from factoids.app import app

__all__ = ["app"]


# Run with (bind to localhost or a private network; only the auth proxy should reach it):
#   uvicorn factoids_api:app --host 127.0.0.1 --port 8000
#
# Dependencies:
#   pip install fastapi uvicorn httpx "qdrant-client>=1.8" "pydantic>=2" pillow
#
# Optional environment variables:
#   PROXY_SHARED_SECRET  require "X-Proxy-Secret: <value>" on every request
#   APP_TIMEZONE         e.g. Europe/Amsterdam (date shown to the LLM)
#   MAX_TEXT_CHARS, MAX_QUERY_CHARS, MAX_SUMMARIZE_IDS, MAX_CONTEXT_CHARS, MAX_SEARCH_OFFSET
#
# Logging:
#   LOG_LEVEL=INFO|DEBUG|WARNING   level for the factoids_api logger (default INFO)
#
# Image enrichment (on by default; needs a vision-capable LLM and, ideally, Pillow):
#   ENRICH_ENABLED=0            turn the background worker off
#   VISION_URL / VISION_MODEL / VISION_API_KEY   default to LLM_URL / LLM_MODEL / LLM_API_KEY
#   ENRICH_ALLOWED_HOSTS=nas.lan,photos.home     LAN hosts the fetcher may contact
#   ENRICH_VERSION=2            bump to re-describe every image (e.g. after changing the model)
#   ENRICH_BACKFILL=0           don't touch factoids that predate this feature
#   (more knobs: ENRICH_BATCH, ENRICH_MAX_IMAGES, ENRICH_MAX_IMAGE_BYTES, ENRICH_IMAGE_MAX_DIM, ...)
