/* =====================================================================
 * URL / history  (?q=… so the back button and shareable links work)
 *
 *  commit : Enter / Search button. Adds a history entry.
 *  typing : search-as-you-type. A burst of typing shares one entry.
 *  none   : page load, back/forward, refresh after edit/delete.
 * ===================================================================== */

import { BASE_TITLE } from './config.js';

export function getUrlQuery() {
  return (new URLSearchParams(location.search).get('q') || '').trim();
}

export function syncUrl(query, mode) {
  if (mode === 'none') return;

  const url = new URL(location.href);
  if (query) url.searchParams.set('q', query);
  else url.searchParams.delete('q');

  const current = getUrlQuery();
  if (query !== current) url.hash = '';
  const wasTyped = Boolean(history.state?.typed);

  if (mode === 'commit') {
    if (wasTyped || query === current) {
      history.replaceState({ q: query }, '', url);
    } else {
      history.pushState({ q: query }, '', url);
    }
  } else if (mode === 'typing') {
    if (query === current) return;
    if (wasTyped) history.replaceState({ q: query, typed: true }, '', url);
    else history.pushState({ q: query, typed: true }, '', url);
  }
}

export function updateTitle(query) {
  document.title = query ? `${query} – ${BASE_TITLE}` : BASE_TITLE;
}
