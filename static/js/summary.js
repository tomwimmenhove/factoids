// The AI-summary panel.

import { apiFetch } from './api.js';
import { els } from './dom.js';
import { enhanceContent, renderMarkdown } from './markdown.js';
import { state } from './state.js';
import { isAbort } from './util.js';

const SUMMARY_EMPTY_TEXT = 'Search something to generate a summary.';

export function resetSummary(message = '') {
  els.summaryLoading.hidden = true;
  els.summaryWrap.hidden = true;
  els.summaryEmpty.hidden = false;
  els.summaryEmpty.textContent = message || SUMMARY_EMPTY_TEXT;
  els.summaryBadge.textContent = '';
}

export function setSummaryLoading(message) {
  els.summaryLoadingText.textContent = message;
  els.summaryLoading.hidden = false;
  els.summaryWrap.hidden = true;
  els.summaryEmpty.hidden = true;
  els.summaryBadge.textContent = '';
}

export async function updateSummary(query, ids, signal, seq) {
  if (!ids.length) {
    resetSummary('No IDs to summarize.');
    return;
  }

  try {
    const data = await apiFetch('/summarize', {
      method: 'POST',
      body: JSON.stringify({ query, ids }),
      signal,
    });

    if (seq !== state.searchSeq) return;

    els.summaryText.innerHTML = renderMarkdown(data.answer || '');
    enhanceContent(els.summaryText);
    els.summaryInfo.textContent = `${ids.length} factoid UUID${ids.length === 1 ? '' : 's'} used`;
    els.summaryLoading.hidden = true;
    els.summaryWrap.hidden = false;
    els.summaryEmpty.hidden = true;
    els.summaryBadge.textContent = 'Summary ready';
  } catch (error) {
    if (isAbort(error) || seq !== state.searchSeq) return;
    els.summaryLoading.hidden = true;
    els.summaryWrap.hidden = false;
    els.summaryEmpty.hidden = true;
    els.summaryText.textContent = `Summary failed: ${error.message}`;
    els.summaryInfo.textContent = '';
    els.summaryBadge.textContent = 'Summary unavailable';
  }
}
