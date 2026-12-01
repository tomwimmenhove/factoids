"""Error types that tell the worker whether an image is worth retrying."""
from __future__ import annotations

import httpx
from qdrant_client.http.exceptions import ResponseHandlingException, UnexpectedResponse


class TransientError(Exception):
    """Worth retrying later (timeout, 5xx, a service is down)."""


class PermanentError(Exception):
    """This image can never be described (404, not an image, blocked host, ...)."""


RETRYABLE = (TransientError, ResponseHandlingException, UnexpectedResponse, httpx.HTTPError)
