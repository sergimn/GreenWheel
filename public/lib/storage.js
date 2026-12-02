// Per-browser storage for conveniences only (session, language, active booking). localStorage can be
// missing or throw (private mode, blocked site data), so every call here fails quietly.

export const KEYS = {
  session: 'gw-session',
  locale: 'gw-locale',
  activeBooking: 'gw-active-booking',
  alerts: 'gw-alerts', // 'on' only after the passenger pressed Avisos and the browser allowed it
};

function store() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** @param {string} key @returns {string | null} */
export function readItem(key) {
  try {
    return store()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** @param {string} key @param {string} value */
export function writeItem(key, value) {
  try {
    store()?.setItem(key, value);
  } catch {
    // Storage unavailable: the value lasts until the page is reloaded.
  }
}

/** @param {string} key */
export function removeItem(key) {
  try {
    store()?.removeItem(key);
  } catch {
    // Nothing to remove.
  }
}

/** @param {string} key @returns {any} the parsed value, or null when missing or not JSON */
export function readJson(key) {
  try {
    return JSON.parse(readItem(key) ?? 'null');
  } catch {
    return null;
  }
}

/** @param {string} key @param {unknown} value */
export function writeJson(key, value) {
  writeItem(key, JSON.stringify(value));
}
