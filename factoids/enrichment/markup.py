"""Image references inside factoid text, and what gets stored/embedded for them."""
from __future__ import annotations

import hashlib
import html as htmllib
import re
from typing import Any

from ..config import ENRICH_MAX_IMAGES, ENRICH_VERSION


_MD_IMG = re.compile(r"""!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)""")
_HTML_IMG = re.compile(r"<img\b[^>]*>", re.IGNORECASE)


def _html_attr(tag: str, name: str) -> str:
    m = re.search(rf"""(?<![\w-]){name}\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))""", tag, re.IGNORECASE)
    if not m:
        return ""
    return htmllib.unescape(next(g for g in m.groups() if g is not None))


def _supported_image_url(url: str) -> bool:
    return url.lower().startswith(("http://", "https://", "data:image/", "/static/"))


def extract_images(text: str) -> list[dict[str, str]]:
    """Image references (markdown or <img>) in a factoid, in order, de-duplicated and capped."""
    found: list[tuple[int, str, str]] = []
    for m in _MD_IMG.finditer(text):
        found.append((m.start(), m.group(2), m.group(1)))
    for m in _HTML_IMG.finditer(text):
        src = _html_attr(m.group(0), "src")
        if src:
            found.append((m.start(), src, _html_attr(m.group(0), "alt")))
    found.sort(key=lambda item: item[0])

    images: list[dict[str, str]] = []
    seen: set[str] = set()
    for _pos, url, alt in found:
        url = url.strip()
        if url in seen or not _supported_image_url(url):
            continue
        seen.add(url)
        images.append({"url": url, "alt": alt.strip()[:200]})
        if len(images) >= ENRICH_MAX_IMAGES:
            break
    return images


def pending_payload(text: str, images: list[dict[str, str]]) -> dict[str, Any]:
    return {
        "enrich_state": "pending",
        "enrich_version": ENRICH_VERSION,
        "images": images,
        "text_hash": hashlib.sha256(text.encode("utf-8")).hexdigest(),
        "enrich_attempts": 0,
        "next_attempt_at": 0.0,
    }


def text_for_embedding(text: str) -> str:
    """The factoid text without image markup / data URIs (descriptions replace them)."""
    text = _MD_IMG.sub("", text)
    text = _HTML_IMG.sub("", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def build_embedding_text(text: str, images: list[dict[str, Any]]) -> str:
    parts = [text_for_embedding(text)]
    number = 0
    for img in images:
        description = str(img.get("description") or "").strip()
        if not description:
            continue
        number += 1
        alt = str(img.get("alt") or "").strip()
        label = f"[Image {number}: {alt}]" if alt else f"[Image {number}]"
        parts.append(f"{label} {description}")
    return "\n\n".join(p for p in parts if p)
