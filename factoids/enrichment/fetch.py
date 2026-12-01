"""Safe server-side image fetching: data URIs, files under static/, and remote URLs
(pinned to a validated public IP, manual redirects, size cap)."""
from __future__ import annotations

import asyncio
import base64
import ipaddress
import re
import socket
from typing import Any, Optional
from urllib.parse import unquote, urljoin, urlsplit, urlunsplit

import httpx

from ..config import (
    ENRICH_ALLOWED_HOSTS,
    ENRICH_FETCH_TIMEOUT,
    ENRICH_MAX_IMAGE_BYTES,
    ENRICH_MAX_REDIRECTS,
    STATIC_DIR,
)
from .errors import PermanentError, TransientError


def _is_public(addr: Any) -> bool:
    if addr.version == 6:
        if addr.ipv4_mapped is not None:
            addr = addr.ipv4_mapped
        elif addr.sixtofour is not None:
            addr = addr.sixtofour
        elif addr.teredo is not None:
            addr = addr.teredo[1]
        elif addr in ipaddress.ip_network("64:ff9b::/96"):  # NAT64
            return False
    return addr.is_global


async def _resolve_public_ip(host: str, port: int) -> str:
    """Resolve `host` and return one address, refusing private/internal targets."""
    try:
        addrs = [ipaddress.ip_address(host)]
    except ValueError:
        try:
            infos = await asyncio.get_running_loop().getaddrinfo(host, port, type=socket.SOCK_STREAM)
        except socket.gaierror as exc:
            raise TransientError(f"DNS lookup failed for {host}") from exc
        addrs = [ipaddress.ip_address(info[4][0].split("%")[0]) for info in infos]

    if not addrs:
        raise TransientError(f"no addresses for {host}")
    if host.lower() not in ENRICH_ALLOWED_HOSTS:
        blocked = [a for a in addrs if not _is_public(a)]
        if blocked:  # a single internal address is enough to refuse (DNS tricks)
            raise PermanentError(f"blocked non-public address ({blocked[0]})")

    addrs.sort(key=lambda a: a.version)  # prefer IPv4
    return str(addrs[0])


def _sniff_image_type(data: bytes) -> Optional[str]:
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def _decode_data_uri(url: str) -> bytes:
    m = re.match(r"data:image/[a-z0-9.+-]+;base64,(.*)$", url, re.IGNORECASE | re.DOTALL)
    if not m:
        raise PermanentError("unsupported data URI")
    encoded = re.sub(r"\s+", "", m.group(1))
    if len(encoded) * 3 // 4 > ENRICH_MAX_IMAGE_BYTES:
        raise PermanentError("image too large")
    try:
        return base64.b64decode(encoded)
    except ValueError as exc:
        raise PermanentError("invalid base64 image") from exc


def _read_static_file(url: str) -> bytes:
    root = STATIC_DIR.resolve()
    path = (root / unquote(urlsplit(url).path)[len("/static/"):]).resolve()
    try:
        path.relative_to(root)
    except ValueError as exc:
        raise PermanentError("path outside the static directory") from exc
    if not path.is_file():
        raise PermanentError("static file not found")
    if path.stat().st_size > ENRICH_MAX_IMAGE_BYTES:
        raise PermanentError("image too large")
    return path.read_bytes()


async def _download(client: httpx.AsyncClient, url: str) -> bytes:
    """GET with the connection pinned to a validated IP, manual redirects, size cap."""
    current = url
    for _ in range(ENRICH_MAX_REDIRECTS + 1):
        try:
            parts = urlsplit(current)
            port_in_url = parts.port
        except ValueError as exc:
            raise PermanentError("invalid URL") from exc
        if parts.scheme not in ("http", "https") or not parts.hostname:
            raise PermanentError("unsupported URL")

        https = parts.scheme == "https"
        host = parts.hostname
        port = port_in_url or (443 if https else 80)
        ip = await _resolve_public_ip(host, port)

        ip_netloc = f"[{ip}]" if ":" in ip else ip
        pinned = urlunsplit((parts.scheme, f"{ip_netloc}:{port}", parts.path or "/", parts.query, ""))
        host_header = f"[{host}]" if ":" in host else host
        if port != (443 if https else 80):
            host_header += f":{port}"

        try:
            async with client.stream(
                "GET",
                pinned,
                headers={
                    "Host": host_header,
                    "User-Agent": "FactoidsImageFetcher/1.0",
                    "Accept": "image/*;q=1.0,*/*;q=0.1",
                },
                extensions={"sni_hostname": host} if https else {},
            ) as resp:
                if resp.status_code in (301, 302, 303, 307, 308):
                    location = resp.headers.get("location")
                    if not location:
                        raise PermanentError("redirect without Location header")
                    current = urljoin(current, location)  # validated again on the next loop
                    continue
                if resp.status_code == 429 or resp.status_code >= 500:
                    raise TransientError(f"HTTP {resp.status_code}")
                if resp.status_code >= 400:
                    raise PermanentError(f"HTTP {resp.status_code}")

                declared = resp.headers.get("content-length", "")
                if declared.isdigit() and int(declared) > ENRICH_MAX_IMAGE_BYTES:
                    raise PermanentError("image too large")

                chunks: list[bytes] = []
                size = 0
                async for chunk in resp.aiter_bytes(65536):
                    size += len(chunk)
                    if size > ENRICH_MAX_IMAGE_BYTES:
                        raise PermanentError("image too large")
                    chunks.append(chunk)
                return b"".join(chunks)
        except httpx.HTTPError as exc:
            raise TransientError(f"download failed ({type(exc).__name__})") from exc

    raise PermanentError("too many redirects")


async def fetch_image(client: httpx.AsyncClient, url: str) -> tuple[bytes, str]:
    """Return (bytes, mime) for an image reference, or raise Permanent/TransientError."""
    if url.lower().startswith("data:"):
        data = _decode_data_uri(url)
    elif url.startswith("/static/"):
        data = await asyncio.to_thread(_read_static_file, url)
    else:
        try:
            data = await asyncio.wait_for(_download(client, url), timeout=ENRICH_FETCH_TIMEOUT)
        except asyncio.TimeoutError as exc:
            raise TransientError("download timed out") from exc

    mime = _sniff_image_type(data)
    if mime is None:
        raise PermanentError("not a supported image (png, jpeg, gif, webp)")
    return data, mime
