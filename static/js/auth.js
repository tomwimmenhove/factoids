// Auth banner ("please log in again") and the login-in-a-new-tab helper.

import { els } from './dom.js';

export function openLoginTab() {
  // Opens the app in a new tab: the auth portal intercepts it, and sends
  // the user back here afterwards. Keeps any unsaved editor text intact.
  window.open(location.href, '_blank', 'noopener');
}

export function showAuthBanner(message) {
  els.authBannerMsg.textContent = message;
  els.authBanner.hidden = false;
}

export function hideAuthBanner() {
  els.authBanner.hidden = true;
}

export function initAuth() {
  els.authLoginBtn.addEventListener('click', openLoginTab);
  els.authDismissBtn.addEventListener('click', hideAuthBanner);
}
