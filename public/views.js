// The four screens of the app. Exactly one is shown at a time.

const VIEWS = /** @type {const} */ ({
  login: 'login-view',
  booking: 'booking-view',
  history: 'history-view',
  token: 'token-view',
});

/** @typedef {keyof typeof VIEWS} ViewName */

/** Shows one screen and hides the others. @param {ViewName} name */
export function showView(name) {
  for (const [view, id] of Object.entries(VIEWS)) {
    document.getElementById(id)?.classList.toggle('hidden', view !== name);
  }
}

/** The top bar shows Historial and Sortir only when signed in. Sessió is always there. @param {boolean} signedIn */
export function setSignedIn(signedIn) {
  for (const id of ['history-btn', 'logout-btn']) {
    document.getElementById(id)?.classList.toggle('hidden', !signedIn);
  }
  document.getElementById('token-btn')?.classList.remove('hidden');
}
