// The wait for a taxi, before one is assigned: how long it has lasted and how to word it. No DOM here.
//
// On 2 December 2026 every search ended (taxi assigned, or cancelled because none was free) between
// 2 min 41 s and 3 min 25 s. So the wording only changes after 3 minutes, and it never promises that
// the server will cancel: nothing in the booking says it will.

/** From this long on, the search is called longer than usual. */
export const LONG_SEARCH_SECONDS = 180;

/**
 * Whole seconds the search has lasted. Counts from the booking's creation time when the API gives
 * one, otherwise from when this page started following it. Never negative, so a phone clock running
 * a little behind the server shows 0:00 rather than a negative time.
 * @param {string | null | undefined} createdAt ISO time from the API
 * @param {number | null | undefined} seenSince ms timestamp of when this page first saw the booking
 * @param {number} now ms timestamp
 * @returns {number | null} null when neither start time is known
 */
export function searchSeconds(createdAt, seenSince, now) {
  const created = createdAt ? Date.parse(createdAt) : NaN;
  const start = Number.isFinite(created) ? created : seenSince;
  if (start == null || !Number.isFinite(start)) return null;
  return Math.max(0, Math.floor((now - start) / 1000));
}

/** "2:05", or "1:02:05" past an hour. @param {number} seconds */
export function formatElapsed(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/**
 * The key of the text that goes under the search timer.
 * @param {number | null} seconds
 * @returns {'wait.hint' | 'wait.hintLong'}
 */
export function searchHintKey(seconds) {
  return seconds != null && seconds >= LONG_SEARCH_SECONDS ? 'wait.hintLong' : 'wait.hint';
}

/**
 * Whole seconds from the booking's creation to its end, from the server's own times, or null.
 * @param {string | null | undefined} createdAt
 * @param {string | null | undefined} endedAt
 */
export function searchDuration(createdAt, endedAt) {
  const a = createdAt ? Date.parse(createdAt) : NaN;
  const b = endedAt ? Date.parse(endedAt) : NaN;
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return Math.floor((b - a) / 1000);
}
