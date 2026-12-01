// API layer: fetch wrapper with auth-expiry detection, plus the add/delete calls.

import { hideAuthBanner, showAuthBanner } from './auth.js';
import { isAbort } from './util.js';

class ApiError extends Error {
  constructor(message, { status = 0, auth = false } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.auth = auth;
  }
}

function authFailure(status = 401) {
  const message = status === 403
    ? 'Access denied (403). Your login session may have expired, or your account may not be allowed to use this app. Log in again, then retry.'
    : 'You are not signed in, or your login session has expired. Log in again, then retry.';
  showAuthBanner(message);
  return new ApiError(message, { status, auth: true });
}

// When a request fails at the network level, it may be because the auth
// portal redirected it to another origin (blocked by CORS). A HEAD request
// that is not allowed to follow redirects tells us whether that happened.
async function sessionLooksExpired() {
  try {
    const probe = await fetch(`${location.pathname}?_session_check=${Date.now()}`, {
      method: 'HEAD',
      redirect: 'manual',
      cache: 'no-store',
      credentials: 'same-origin',
    });
    return probe.type === 'opaqueredirect' || probe.status === 401 || probe.status === 403;
  } catch {
    return false;
  }
}

function formatDetail(detail) {
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail.map((d) => d?.msg ?? JSON.stringify(d)).join('; ');
  }
  return JSON.stringify(detail);
}

async function readErrorDetail(response) {
  const fallback = `${response.status} ${response.statusText}`.trim();
  let text = '';
  try {
    text = await response.text();
  } catch {
    return fallback;
  }
  if (!text) return fallback;
  try {
    const body = JSON.parse(text);
    return formatDetail(body?.detail ?? body) || fallback;
  } catch {
    return /^\s*</.test(text) ? fallback : text.slice(0, 300);
  }
}

export async function apiFetch(path, options = {}) {
  const headers = new Headers(options.headers || {});
  headers.set('Content-Type', 'application/json');
  headers.set('Accept', 'application/json');
  headers.set('X-Requested-With', 'XMLHttpRequest'); // lets auth proxies answer 401 instead of redirecting

  let response;
  try {
    response = await fetch(path, { ...options, headers });
  } catch (error) {
    if (isAbort(error)) throw error;
    if (navigator.onLine === false) throw new ApiError('You appear to be offline.');
    if (await sessionLooksExpired()) throw authFailure(401);
    throw new ApiError('Could not reach the server.');
  }

  if (response.status === 401 || response.status === 403) {
    throw authFailure(response.status);
  }

  if (!response.ok) {
    throw new ApiError(await readErrorDetail(response), { status: response.status });
  }

  // A login page served in place of JSON means the session is gone.
  if (response.status !== 204 && /text\/html/i.test(response.headers.get('content-type') || '')) {
    throw authFailure(401);
  }

  hideAuthBanner();
  if (response.status === 204) return null;
  return await response.json();
}

export const addFactoid = (text) =>
  apiFetch('/factoids', { method: 'POST', body: JSON.stringify({ text }) });

export const deleteFactoid = (id) =>
  apiFetch(`/factoids/${encodeURIComponent(id)}`, { method: 'DELETE' });
