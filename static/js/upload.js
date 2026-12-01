// Pasting an image into the editor: upload it, then insert the Markdown for it.

import { UPLOAD_ORIGIN, UPLOAD_URL } from './config.js';
import { showAuthBanner } from './auth.js';
import { els } from './dom.js';
import { state } from './state.js';

export function initUpload() {
  els.editorText.addEventListener('paste', async (event) => {
    const items = Array.from(event.clipboardData?.items || []);
    const imageItem = items.find(
      (item) => item.kind === 'file' && item.type.startsWith('image/'),
    );
    if (!imageItem) return;

    const file = imageItem.getAsFile();
    if (!file) return;

    event.preventDefault();

    const field = els.editorText;
    const start = field.selectionStart;
    const end = field.selectionEnd;
    const placeholder = `__UPLOADING_IMAGE_${crypto.randomUUID()}__`;

    field.value = field.value.slice(0, start) + placeholder + field.value.slice(end);
    const caret = start + placeholder.length;
    field.setSelectionRange(caret, caret);

    const replacePlaceholder = (replacement) => {
      const idx = field.value.indexOf(placeholder);
      if (idx === -1) return;
      field.value = field.value.slice(0, idx) + replacement + field.value.slice(idx + placeholder.length);
      field.setSelectionRange(idx + replacement.length, idx + replacement.length);
    };

    state.pendingUploads += 1;
    try {
      const form = new FormData();
      form.append('files', file, file.name || 'pasted-image.png');

      let res;
      try {
        res = await fetch(UPLOAD_URL, { method: 'POST', body: form });
      } catch {
        throw new Error('could not reach the upload server (if you are behind a login, your session may have expired)');
      }

      if (res.status === 401 || res.status === 403) {
        showAuthBanner('The image upload was refused. Your login session may have expired. Log in again, then paste the image again.');
        throw new Error(`not authorized (${res.status}), log in again`);
      }
      if (!res.ok) throw new Error(`upload failed: ${res.status}`);

      const data = await res.json();
      const uploaded = data?.files?.[0];
      if (!uploaded?.url) throw new Error('unexpected response from upload server');

      const url = new URL(uploaded.url, UPLOAD_ORIGIN).href;
      const rawName = String(uploaded.filename || file.name || 'image');
      const alt = rawName
        .replace(/\.[^./\\]+$/, '')
        .replace(/[\[\]]/g, '')
        || 'image';
      replacePlaceholder(`![${alt}](${url})`);
    } catch (error) {
      replacePlaceholder(`[image upload failed: ${error.message || error}]`);
      console.error(error);
    } finally {
      state.pendingUploads -= 1;
    }
  });
}
