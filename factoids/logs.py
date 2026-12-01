"""Shared logger for the whole service.

The logger name stays "factoids_api" on purpose: it is what shows up in your log
lines and what LOG_LEVEL applies to.
"""
from __future__ import annotations

import logging
import os


log = logging.getLogger("factoids_api")


def _setup_logging() -> None:
    """uvicorn only configures its own loggers, so without this our INFO lines vanish
    (only WARNING+ leaks through Python's last-resort handler)."""
    log.setLevel(os.getenv("LOG_LEVEL", "INFO").strip().upper() or "INFO")
    if log.handlers or logging.getLogger().handlers:
        return  # the host application already set up logging
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))
    log.addHandler(handler)
    log.propagate = False


_setup_logging()


def _short(value: str, limit: int = 80) -> str:
    """Log-friendly form of a URL (data URIs can be megabytes)."""
    if value.lower().startswith("data:"):
        return value[:30] + "...(data URI)"
    return value if len(value) <= limit else value[: limit - 3] + "..."
