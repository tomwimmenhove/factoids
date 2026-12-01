// Rendering of the status line and the results list.

import { els } from './dom.js';
import { enhanceContent, renderMarkdown } from './markdown.js';
import { formatDate, snippet } from './util.js';

export function setStatusLoading(message) {
  const wrap = document.createElement('span');
  wrap.className = 'loading';
  const spinner = document.createElement('span');
  spinner.className = 'spinner';
  spinner.setAttribute('aria-hidden', 'true');
  wrap.append(spinner, ` ${message}`);
  els.status.replaceChildren(wrap);
}

export function setStatusText(message) {
  els.status.textContent = message || '';
}

export function renderEmpty(message) {
  els.results.replaceChildren();
  const empty = document.createElement('div');
  empty.className = 'empty';
  empty.textContent = message;
  els.results.appendChild(empty);
}

function appendChip(container, text, extraClass = '', title = '') {
  const chip = document.createElement('span');
  chip.className = `chip${extraClass ? ` ${extraClass}` : ''}`;
  chip.textContent = text;
  if (title) chip.title = title;
  container.appendChild(chip);
}

export function renderResults(results, { append = false } = {}) {
  if (!append) {
    els.results.replaceChildren();

    if (!results.length) {
      renderEmpty('No matching factoids found.');
      return;
    }
  }

  const frag = document.createDocumentFragment();
  let number = append ? els.results.querySelectorAll(':scope > .result-card').length : 0;

  for (const item of results) {
    const article = document.createElement('article');
    article.className = 'result-card';
    article.id = String(++number); // 1-based; makes /?q=…#3 jump to the third factoid
    article.dataset.id = item.id;

    const top = document.createElement('div');
    top.className = 'result-top';

    const text = document.createElement('div');
    text.className = 'result-text';
    text.innerHTML = renderMarkdown(item.text || '');
    enhanceContent(text);

    const actions = document.createElement('div');
    actions.className = 'actions';
    const label = snippet(item.text, 60);

    const editBtn = document.createElement('button');
    editBtn.className = 'link-btn edit';
    editBtn.dataset.action = 'edit';
    editBtn.dataset.id = item.id;
    editBtn.textContent = 'Edit';
    editBtn.setAttribute('aria-label', `Edit: ${label}`);

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'link-btn danger';
    deleteBtn.dataset.action = 'delete';
    deleteBtn.dataset.id = item.id;
    deleteBtn.textContent = 'Delete';
    deleteBtn.setAttribute('aria-label', `Delete: ${label}`);

    actions.append(editBtn, deleteBtn);
    top.append(text, actions);

    const meta = document.createElement('div');
    meta.className = 'result-meta';

    if (typeof item.score === 'number') {
      appendChip(meta, `Score ${(item.score * 100).toFixed(1)}%`, 'score');
    }

    if (item.created_at) {
      appendChip(meta, formatDate(item.created_at), '', String(item.created_at));
    }

    article.append(top, meta);
    frag.appendChild(article);
  }

  els.results.appendChild(frag);
}
