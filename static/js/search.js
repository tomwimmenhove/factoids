// Searching: running a query, paging, jumping to #N, the Search button / Enter handling and
// the listeners that drive them.

import { SEARCH_DEBOUNCE_MS, SEARCH_LIMIT, SEARCH_MAX, SEARCH_PAGE_MAX } from './config.js';
import { apiFetch } from './api.js';
import { els } from './dom.js';
import { closeHistory, historyKeydown, recordSearch } from './history.js';
import { renderEmpty, renderResults, setStatusLoading, setStatusText } from './render.js';
import { state } from './state.js';
import { resetSummary, setSummaryLoading, updateSummary } from './summary.js';
import { getUrlQuery, syncUrl, updateTitle } from './url.js';
import { isAbort } from './util.js';

function getUrlHashNumber() {
  const match = /^#(\d+)$/.exec(location.hash);
  return match ? Number(match[1]) : 0;
}

async function jumpToHash(number = getUrlHashNumber()) {
  if (!number) return;
  const seq = state.searchSeq;
  let target = document.getElementById(String(number));

  // The factoid may be further down than the first page: load more until
  // it shows up (or there is nothing more to load).
  while (!target && state.hasMore && number <= SEARCH_MAX && seq === state.searchSeq) {
    const before = state.results.length;
    await loadMore();
    if (state.results.length === before) break;
    target = document.getElementById(String(number));
  }

  if (target && seq === state.searchSeq) target.scrollIntoView();
}

export function initResultLinks() {
  // Clicking an in-page #N link (in the summary or a factoid) scrolls without
  // reloading anything or opening a new tab.
  for (const container of [els.results, els.summaryText]) {
    container.addEventListener('click', (event) => {
      const link = event.target.closest('a[href^="#"]');
      if (!link || !container.contains(link)) return;
      const match = /^#(\d+)$/.exec(link.getAttribute('href'));
      if (!match) return;
      event.preventDefault();
      if (location.hash !== link.hash) {
        history.replaceState(history.state, '', `${location.pathname}${location.search}${link.hash}`);
      }
      jumpToHash(Number(match[1]));
    });
  }
}

export async function runSearch(query, { summary = true, history: historyMode = 'none', count = SEARCH_LIMIT } = {}) {
  clearTimeout(state.debounceTimer);
  state.controller?.abort();
  const controller = new AbortController();
  state.controller = controller;
  const seq = ++state.searchSeq;
  state.activeQuery = query;
  state.moreController?.abort();
  state.loadingMore = false;
  state.nextOffset = 0;
  setHasMore(false);

  syncUrl(query, historyMode);
  updateTitle(query);
  resetSummary();
  setStatusText('');

  if (!query) {
    state.results = [];
    els.resultsMeta.textContent = 'Enter a query to search your factoids.';
    renderEmpty('Type a search term to find factoids.');
    return;
  }

  els.resultsMeta.textContent = `Searching for “${query}”…`;
  setStatusLoading('Running vector search…');
  if (summary) setSummaryLoading('Preparing summary…');

  try {
    // Normally one request for the first page. After an edit/delete we may
    // reload several pages' worth, in chunks the API accepts.
    let results = [];
    let more = false;
    while (results.length < count) {
      const want = Math.min(SEARCH_PAGE_MAX, count - results.length);
      const page = await fetchSearchPage(query, want, results.length, controller.signal);
      if (seq !== state.searchSeq) return;
      results = results.concat(page);
      more = page.length >= want;
      if (!more) break;
    }

    state.results = results;
    state.nextOffset = results.length;
    const n = state.results.length;
    els.resultsMeta.textContent = `Top ${n} result${n === 1 ? '' : 's'} for “${query}”.`;
    renderResults(state.results);
    setHasMore(more && n < SEARCH_MAX);
    if (state.pendingJump) {
      state.pendingJump = false;
      jumpToHash();
    }

    if (!summary) {
      setStatusText('');
      resetSummary('Press Enter or Search for an AI summary.');
      return;
    }

    setStatusText('');
    setSummaryLoading('Generating summary…');
    await updateSummary(
      query,
      state.results.map((r) => r.id).slice(0, SEARCH_LIMIT),
      controller.signal,
      seq,
    );
    if (seq === state.searchSeq) setStatusText('');
  } catch (error) {
    if (isAbort(error) || seq !== state.searchSeq) return;
    els.resultsMeta.textContent = 'Search failed.';
    renderEmpty(`Search error: ${error.message}`);
    setStatusText('');
    resetSummary();
  }
}

// Enter, the Search button and picking a history entry all end up here.
const touchPrimary = window.matchMedia('(pointer: coarse)');
export const submitSearch = () => {
  const query = els.searchInput.value.trim();
  recordSearch(query);
  closeHistory();
  // Clicking the Search button already moves focus off the input, which hides
  // the on-screen keyboard. Do the same for Enter / history picks on touch devices.
  if (touchPrimary.matches) els.searchInput.blur();
  return runSearch(query, { summary: true, history: 'commit' });
};

// After an edit/delete, keep as many results loaded as the user had.
export const refreshSearch = () => {
  const query = els.searchInput.value.trim();
  return runSearch(query, {
    summary: true,
    history: 'none',
    count: query === state.activeQuery ? Math.max(state.nextOffset, SEARCH_LIMIT) : SEARCH_LIMIT,
  });
};

function setHasMore(value) {
  state.hasMore = value;
  els.loadMoreWrap.hidden = !value;
  els.loadMoreBtn.disabled = false;
  els.loadMoreBtn.textContent = 'Load more results';
}

async function fetchSearchPage(query, limit, offset, signal) {
  const data = await apiFetch(
    `/factoids/search?query=${encodeURIComponent(query)}&limit=${limit}&offset=${offset}`,
    { signal },
  );
  return data.results || [];
}

// Fetches only the next page and appends it.
async function loadMore() {
  if (state.loadingMore || !state.hasMore || !state.activeQuery) return;

  const query = state.activeQuery;
  const seq = state.searchSeq;
  const controller = new AbortController();
  state.moreController = controller;
  state.loadingMore = true;
  els.loadMoreBtn.disabled = true;
  els.loadMoreBtn.textContent = 'Loading…';

  try {
    const page = await fetchSearchPage(query, SEARCH_LIMIT, state.nextOffset, controller.signal);
    if (seq !== state.searchSeq) return;

    // Guard against duplicates if rankings shifted (e.g. a note was added).
    const known = new Set(state.results.map((r) => String(r.id)));
    const fresh = page.filter((r) => !known.has(String(r.id)));

    state.results = state.results.concat(fresh);
    state.nextOffset += page.length;
    renderResults(fresh, { append: true });

    const n = state.results.length;
    els.resultsMeta.textContent = `Top ${n} result${n === 1 ? '' : 's'} for “${query}”.`;
    setHasMore(page.length >= SEARCH_LIMIT && state.nextOffset < SEARCH_MAX);
  } catch (error) {
    if (isAbort(error) || seq !== state.searchSeq) return;
    setStatusText(`Could not load more results: ${error.message}`);
    setHasMore(true);
  } finally {
    if (seq === state.searchSeq) state.loadingMore = false;
  }
}

export function initSearch() {
  els.searchBtn.addEventListener('click', submitSearch);

  els.searchInput.addEventListener('keydown', (event) => {
    if (historyKeydown(event)) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      submitSearch();
    }
  });

  // Search-as-you-type shows results only; the (costly) AI summary waits for
  // Enter / the Search button.
  els.searchInput.addEventListener('input', () => {
    clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => {
      const query = els.searchInput.value.trim();
      if (query) runSearch(query, { summary: false, history: 'typing' });
    }, SEARCH_DEBOUNCE_MS);
  });

  els.loadMoreBtn.addEventListener('click', loadMore);

  // Back / forward: restore the query from the URL.
  window.addEventListener('popstate', () => {
    const query = getUrlQuery();
    // Only the #N part changed: just scroll, don't search again.
    if (query === state.activeQuery && state.results.length) {
      jumpToHash();
      return;
    }
    els.searchInput.value = query;
    state.pendingJump = true;
    runSearch(query, { summary: true, history: 'none' });
  });

  // After logging in via another tab, coming back retries automatically.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !els.authBanner.hidden && state.activeQuery) {
      runSearch(state.activeQuery, { summary: true, history: 'none' });
    }
  });
}
