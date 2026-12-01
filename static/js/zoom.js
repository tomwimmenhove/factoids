// Click-to-enlarge images.

import { els } from './dom.js';

function openZoom(img) {
  els.zoomImg.src = img.currentSrc || img.src;
  els.zoomImg.alt = img.alt || '';
  els.zoomDialog.showModal();
}

export function initZoom() {
  els.zoomDialog.addEventListener('click', () => els.zoomDialog.close());
  els.zoomDialog.addEventListener('close', () => els.zoomImg.removeAttribute('src'));

  for (const container of [els.results, els.summaryText]) {
    container.addEventListener('click', (event) => {
      const img = event.target.closest('img');
      if (!img) return;
      event.preventDefault();
      openZoom(img);
    });

    container.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const img = event.target.closest('img');
      if (!img) return;
      event.preventDefault();
      openZoom(img);
    });
  }
}
