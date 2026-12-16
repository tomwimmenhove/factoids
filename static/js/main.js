// Entry point: wires the modules together and starts the app.
//
// Registration order matters wherever two modules listen to the same event on the same
// element, because listeners fire in the order they were added:
//   results / summary click :  initResultLinks (#N jumps)  ->  initZoom  ->  initEditor (edit/delete)
//   search box 'input'      :  initHistory (dropdown)      ->  initSearch (debounced search)
// so keep the calls below in this order.

import { initAuth } from './auth.js';
import { els } from './dom.js';
import { initEditor } from './editor.js';
import { initHistory } from './history.js';
import { renderEmpty } from './render.js';
import { initResultLinks, initSearch, runSearch, submitSearch } from './search.js';
import { state } from './state.js';
import { createTextEditor } from './text-editor.js';
import { getUrlQuery } from './url.js';
import { initUpload } from './upload.js';
import { initZoom } from './zoom.js';

initResultLinks();
initZoom();
const textEditor = createTextEditor({ parent: els.editorText, placeholder: 'Write the factoid here…' });
initUpload(textEditor);
initHistory({ submitSearch });
initSearch();
initEditor(textEditor);
initAuth();

const initialQuery = getUrlQuery();
if (initialQuery) {
  els.searchInput.value = initialQuery;
  state.pendingJump = true;
  runSearch(initialQuery, { summary: true, history: 'none' });
} else {
  renderEmpty('Type a search term to find factoids.');
}
els.searchInput.focus();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((error) => {
      console.warn('Service worker registration failed:', error);
    });
  });
}
