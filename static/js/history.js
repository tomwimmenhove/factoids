// Search history (recent + common searches, kept in this browser only) and the dropdown UI.

import { els } from './dom.js';

const HISTORY_KEY = 'factoids.searchHistory.v1';
const HISTORY_STORE_MAX = 100;
const HISTORY_RECENT_SHOWN = 6;
const HISTORY_COMMON_SHOWN = 4;
const HISTORY_MATCHES_SHOWN = 6;

const HISTORY_ICONS = {
  recent: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.2 1.4"/></svg>',
  common: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 11l4-4 3 3 5-6"/><path d="M10 4h4v4"/></svg>',
  match: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg>',
};

const historyUi = { items: [], active: -1 };
const searchToolbar = els.searchInput.closest('.toolbar');

function loadHistory() {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((e) => e && typeof e.q === 'string' && e.q.trim())
      .map((e) => ({
        q: e.q,
        count: Number(e.count) > 0 ? Number(e.count) : 1,
        last: Number(e.last) || 0,
      }));
  } catch {
    return [];
  }
}

function saveHistory(list) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable (private mode, quota): history just isn't kept */
  }
}

export function recordSearch(query) {
  const q = query.trim();
  if (!q) return;

  const list = loadHistory();
  const key = q.toLowerCase();
  let entry = list.find((e) => e.q.toLowerCase() === key);
  if (entry) {
    entry.q = q;
    entry.count += 1;
    entry.last = Date.now();
  } else {
    entry = { q, count: 1, last: Date.now() };
    list.push(entry);
  }

  // Over the cap: drop the least used, oldest entries (never the one just recorded).
  while (list.length > HISTORY_STORE_MAX) {
    let worst = -1;
    for (let i = 0; i < list.length; i += 1) {
      if (list[i] === entry) continue;
      if (
        worst === -1 ||
        list[i].count < list[worst].count ||
        (list[i].count === list[worst].count && list[i].last < list[worst].last)
      ) {
        worst = i;
      }
    }
    list.splice(worst, 1);
  }
  saveHistory(list);
}

function removeFromHistory(query) {
  const key = query.toLowerCase();
  saveHistory(loadHistory().filter((e) => e.q.toLowerCase() !== key));
}

function clearHistory() {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    /* ignore */
  }
}

const byFrequency = (a, b) => b.count - a.count || b.last - a.last;

// Empty box: recent searches, then frequently used ones not already listed.
// With text: saved searches containing it (prefix matches first).
function historyGroups(typed) {
  const list = loadHistory();
  const needle = typed.trim().toLowerCase();

  if (needle) {
    const entries = list
      .filter((e) => {
        const q = e.q.toLowerCase();
        return q.includes(needle) && q !== needle;
      })
      .sort((a, b) => {
        const pa = a.q.toLowerCase().startsWith(needle) ? 0 : 1;
        const pb = b.q.toLowerCase().startsWith(needle) ? 0 : 1;
        return pa - pb || byFrequency(a, b);
      })
      .slice(0, HISTORY_MATCHES_SHOWN);
    return [{ kind: 'match', title: '', entries }];
  }

  const recent = [...list].sort((a, b) => b.last - a.last).slice(0, HISTORY_RECENT_SHOWN);
  const shown = new Set(recent);
  const common = list
    .filter((e) => e.count >= 2 && !shown.has(e))
    .sort(byFrequency)
    .slice(0, HISTORY_COMMON_SHOWN);
  return [
    { kind: 'recent', title: 'Recent', entries: recent },
    { kind: 'common', title: 'Common', entries: common },
  ];
}

function positionHistory() {
  const input = els.searchInput;
  els.historyMenu.style.left = `${input.offsetLeft}px`;
  els.historyMenu.style.top = `${input.offsetTop + input.offsetHeight + 6}px`;
  els.historyMenu.style.width = `${input.offsetWidth}px`;
}

export function closeHistory() {
  els.historyMenu.hidden = true;
  els.searchInput.setAttribute('aria-expanded', 'false');
  els.searchInput.removeAttribute('aria-activedescendant');
  historyUi.active = -1;
}

function renderHistory() {
  const groups = historyGroups(els.searchInput.value).filter((g) => g.entries.length);
  if (!groups.length) {
    closeHistory();
    return;
  }

  const menu = els.historyMenu;
  menu.replaceChildren();
  historyUi.items = [];
  historyUi.active = -1;
  els.searchInput.removeAttribute('aria-activedescendant');

  for (const group of groups) {
    if (group.title) {
      const heading = document.createElement('div');
      heading.className = 'history-heading';
      heading.setAttribute('role', 'presentation');
      heading.textContent = group.title;
      menu.appendChild(heading);
    }

    for (const entry of group.entries) {
      const index = historyUi.items.length;
      historyUi.items.push(entry.q);

      const row = document.createElement('div');
      row.className = 'history-item';
      row.id = `historyOption${index}`;
      row.setAttribute('role', 'option');
      row.dataset.index = String(index);

      const icon = document.createElement('span');
      icon.className = 'history-icon';
      icon.innerHTML = HISTORY_ICONS[group.kind];

      const text = document.createElement('span');
      text.className = 'history-text';
      text.textContent = entry.q;
      text.title = entry.q;

      row.append(icon, text);

      if (entry.count >= 2) {
        const count = document.createElement('span');
        count.className = 'history-count';
        count.textContent = `×${entry.count}`;
        row.appendChild(count);
      }

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'history-remove';
      remove.tabIndex = -1;
      remove.textContent = '×';
      remove.title = 'Remove from history';
      remove.setAttribute('aria-label', `Remove “${entry.q}” from history`);
      row.appendChild(remove);

      menu.appendChild(row);
    }
  }

  const footer = document.createElement('div');
  footer.className = 'history-footer';
  const clear = document.createElement('button');
  clear.type = 'button';
  clear.className = 'history-clear';
  clear.textContent = 'Clear history';
  footer.appendChild(clear);
  menu.appendChild(footer);

  menu.hidden = false;
  els.searchInput.setAttribute('aria-expanded', 'true');
  positionHistory();
}

function setActiveHistory(index) {
  const rows = els.historyMenu.querySelectorAll('.history-item');
  rows.forEach((row, i) => {
    const on = i === index;
    row.classList.toggle('active', on);
    row.setAttribute('aria-selected', on ? 'true' : 'false');
    if (on) {
      els.searchInput.setAttribute('aria-activedescendant', row.id);
      row.scrollIntoView({ block: 'nearest' });
    }
  });
  historyUi.active = index;
}

// Injected by initHistory() so this module does not have to import search.js
// (which imports this one).
let submitSearch = () => {};

function pickHistory(query) {
  els.searchInput.value = query;
  submitSearch();
}

// Returns true when the key was used by the history list.
export function historyKeydown(event) {
  const open = !els.historyMenu.hidden;

  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    if (!open) {
      if (event.key !== 'ArrowDown') return false;
      event.preventDefault();
      renderHistory();
      if (!els.historyMenu.hidden) setActiveHistory(0);
      return true;
    }
    event.preventDefault();
    const n = historyUi.items.length;
    const next = event.key === 'ArrowDown'
      ? (historyUi.active + 1) % n
      : (historyUi.active <= 0 ? n - 1 : historyUi.active - 1);
    setActiveHistory(next);
    return true;
  }

  if (event.key === 'Escape' && open) {
    event.preventDefault();
    closeHistory();
    return true;
  }

  // Enter only picks an entry that was explicitly highlighted with the arrow
  // keys; otherwise it is a normal search, exactly like the Search button.
  if (event.key === 'Enter' && open && historyUi.active >= 0) {
    event.preventDefault();
    pickHistory(historyUi.items[historyUi.active]);
    return true;
  }

  return false;
}

export function initHistory({ submitSearch: submit }) {
  submitSearch = submit;

  // Keep focus in the search box while interacting with the list.
  els.historyMenu.addEventListener('mousedown', (event) => event.preventDefault());

  els.historyMenu.addEventListener('click', (event) => {
    if (event.target.closest('.history-clear')) {
      clearHistory();
      closeHistory();
      return;
    }

    const row = event.target.closest('.history-item');
    if (!row) return;
    const query = historyUi.items[Number(row.dataset.index)];
    if (query === undefined) return;

    if (event.target.closest('.history-remove')) {
      removeFromHistory(query);
      renderHistory();
      return;
    }
    pickHistory(query);
  });

  els.searchInput.addEventListener('click', () => {
    if (els.historyMenu.hidden) renderHistory();
  });
  els.searchInput.addEventListener('input', renderHistory);
  searchToolbar.addEventListener('focusout', (event) => {
    if (!searchToolbar.contains(event.relatedTarget)) closeHistory();
  });
  window.addEventListener('resize', () => {
    if (!els.historyMenu.hidden) positionHistory();
  });
}
