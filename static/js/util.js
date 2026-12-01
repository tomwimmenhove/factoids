// Small pure helpers.

export const isAbort = (error) => error?.name === 'AbortError';

export function snippet(text, max = 160) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const hasTime = /T|\d:\d/.test(String(value));
  return new Intl.DateTimeFormat(undefined, hasTime
    ? { dateStyle: 'medium', timeStyle: 'short' }
    : { dateStyle: 'medium' }).format(date);
}
