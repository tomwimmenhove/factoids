"""All environment-driven settings. Everything is read once, at import time."""
from __future__ import annotations

import os
import tempfile
from pathlib import Path
from zoneinfo import ZoneInfo


# --------------------------------------------------------------------------- #
# Configuration
# --------------------------------------------------------------------------- #

LLM_URL = os.getenv("LLM_URL", "http://localhost:8088/v1/chat/completions")
LLM_MODEL = os.getenv("LLM_MODEL", "default")
LLM_API_KEY = os.getenv("LLM_API_KEY")

QDRANT_URL = os.getenv("QDRANT_URL", "http://192.168.0.9:6333")
QDRANT_API_KEY = os.getenv("QDRANT_API_KEY")
QDRANT_COLLECTION = os.getenv("QDRANT_COLLECTION", "factoids")
EMBEDDINGS_URL = os.getenv("EMBEDDINGS_URL", "http://localhost:8087/v1/embeddings")
EMBEDDINGS_MODEL = os.getenv("EMBEDDINGS_MODEL")
STATIC_DIR = Path(os.getenv("STATIC_DIR", "static"))

# Optional hardening: if set, every request must carry this value in the
# X-Proxy-Secret header (configure your reverse proxy to add it).
PROXY_SHARED_SECRET = os.getenv("PROXY_SHARED_SECRET")

# Optional: IANA timezone for the date shown to the LLM (e.g. "Europe/Amsterdam").
# Unset = the container's local timezone.
_tz_name = os.getenv("APP_TIMEZONE")
APP_TZ = ZoneInfo(_tz_name) if _tz_name else None

# Input limits
MAX_TEXT_CHARS = int(os.getenv("MAX_TEXT_CHARS", "8000"))
MAX_QUERY_CHARS = int(os.getenv("MAX_QUERY_CHARS", "2000"))
MAX_SUMMARIZE_IDS = int(os.getenv("MAX_SUMMARIZE_IDS", "50"))
MAX_SEARCH_OFFSET = int(os.getenv("MAX_SEARCH_OFFSET", "1000"))


def _env_bool(name: str, default: bool) -> bool:
    return os.getenv(name, "1" if default else "0").strip().lower() in ("1", "true", "yes", "on")


# Image enrichment: a background worker describes images found in factoids with a
# vision LLM and re-embeds the factoid (text + descriptions). ON by default; set ENRICH_ENABLED=0 to disable.
ENRICH_ENABLED = _env_bool("ENRICH_ENABLED", True)
ENRICH_VERSION = os.getenv("ENRICH_VERSION", "1")  # bump to re-describe everything
ENRICH_BACKFILL = _env_bool("ENRICH_BACKFILL", True)  # also pick up factoids that predate the feature
ENRICH_BATCH = int(os.getenv("ENRICH_BATCH", "5"))
ENRICH_IDLE_SECONDS = float(os.getenv("ENRICH_IDLE_SECONDS", "30"))
ENRICH_ERROR_PAUSE = float(os.getenv("ENRICH_ERROR_PAUSE", "30"))
ENRICH_MAINTENANCE_SECONDS = float(os.getenv("ENRICH_MAINTENANCE_SECONDS", "600"))
ENRICH_MAX_ATTEMPTS = int(os.getenv("ENRICH_MAX_ATTEMPTS", "5"))
ENRICH_MAX_IMAGES = int(os.getenv("ENRICH_MAX_IMAGES", "5"))
ENRICH_MAX_IMAGE_BYTES = int(os.getenv("ENRICH_MAX_IMAGE_BYTES", str(10 * 1024 * 1024)))
ENRICH_IMAGE_MAX_DIM = int(os.getenv("ENRICH_IMAGE_MAX_DIM", "1280"))
ENRICH_MAX_DESCRIPTION_CHARS = int(os.getenv("ENRICH_MAX_DESCRIPTION_CHARS", "1500"))
ENRICH_FETCH_TIMEOUT = float(os.getenv("ENRICH_FETCH_TIMEOUT", "45"))
ENRICH_MAX_REDIRECTS = int(os.getenv("ENRICH_MAX_REDIRECTS", "3"))
# Hostnames that may resolve to private/LAN addresses (e.g. your NAS). Default: none.
ENRICH_ALLOWED_HOSTS = {
    h.strip().lower() for h in os.getenv("ENRICH_ALLOWED_HOSTS", "").split(",") if h.strip()
}
ENRICH_LOCK_FILE = os.getenv("ENRICH_LOCK_FILE", os.path.join(tempfile.gettempdir(), "factoids_enrich.lock"))

# Vision model (OpenAI-compatible chat endpoint). Defaults to the normal LLM settings.
VISION_URL = os.getenv("VISION_URL", LLM_URL)
VISION_MODEL = os.getenv("VISION_MODEL", LLM_MODEL)
VISION_API_KEY = os.getenv("VISION_API_KEY", LLM_API_KEY)
VISION_TIMEOUT = float(os.getenv("VISION_TIMEOUT", "300"))
VISION_MAX_TOKENS = int(os.getenv("VISION_MAX_TOKENS", "500"))
MAX_CONTEXT_CHARS = int(os.getenv("MAX_CONTEXT_CHARS", "60000"))
