# Image enrichment: a background worker that describes images found in factoids.
#
#   errors.py       Transient/Permanent error types (retry vs. give up)
#   markup.py       finding image references in factoid text, payload + embedding text
#   fetch.py        safe server-side image fetching (SSRF guards)
#   vision.py       decode/downscale + vision-LLM description
#   maintenance.py  backfill and re-queue of points
#   worker.py       the worker loop and per-point processing
#
# --------------------------------------------------------------------------- #
# Image enrichment (background worker)
#
# Per-point payload fields added by this feature (existing fields are untouched):
#   enrich_state    "none" | "pending" | "done" | "failed"
#   enrich_version  ENRICH_VERSION the point was processed with
#   images          [{url, alt, description?, error?}]
#   text_hash       sha256 of `text` (detects edits while the worker is busy)
#   enrich_attempts, next_attempt_at (epoch seconds), enrich_error
# `text` itself is never modified; only the vector and these fields change.
# --------------------------------------------------------------------------- #
