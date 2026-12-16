// Live preview under the editor textarea: renders the note's Markdown so pasted
// images show up as real images instead of only `![alt](url)` source text.
// The textarea stays the single source of truth; the preview is read-only.

import { els } from './dom.js';
import { renderMarkdown } from './markdown.js';

const UPLOADING_RE = /__UPLOADING_IMAGE_[0-9a-f-]+__/gi;
const HAS_IMAGE_RE = /!\[[^\]]*\]\([^)\s]+[^)]*\)|__UPLOADING_IMAGE_[0-9a-f-]+__/i;
const DEBOUNCE_MS = 150;

let timer = null;
let lastSource = null;

// Re-renders right away. The preview is only shown while the text contains an
// image (or one that is still uploading), so plain notes look exactly as before.
export function refreshEditorPreview() {
  clearTimeout(timer);

  const source = els.editorText.value;
  if (source === lastSource) return;
  lastSource = source;

  if (!HAS_IMAGE_RE.test(source)) {
    els.editorPreview.hidden = true;
    els.editorPreview.replaceChildren();
    return;
  }

  const shown = source.replace(UPLOADING_RE, '*Uploading image…*');
  els.editorPreview.innerHTML = renderMarkdown(shown);
  els.editorPreview.hidden = false;
}

export function initEditorPreview() {
  els.editorText.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(refreshEditorPreview, DEBOUNCE_MS);
  });
}
