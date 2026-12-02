// Polls one thing on a chain of timeouts: the next request starts only after the last one answered,
// so slow replies never pile up. No DOM access: the page calls pollNow() on visibilitychange,
// pageshow and online, and gets each result or error through the callbacks.

export const POLL_INTERVAL_MS = 8000;
// Waits after 1, 2 and 3+ errors in a row. Reset by the next success.
export const ERROR_BACKOFF_MS = [8000, 16000, 30000];

/**
 * The wait before the next poll after `failures` errors in a row (0 = the last poll worked).
 * @param {number} failures
 * @param {number} [intervalMs]
 * @param {number[]} [backoffMs]
 */
export function nextDelay(failures, intervalMs = POLL_INTERVAL_MS, backoffMs = ERROR_BACKOFF_MS) {
  if (failures <= 0) return intervalMs;
  return backoffMs[Math.min(failures, backoffMs.length) - 1];
}

/**
 * @typedef {object} PollErrorInfo
 * @property {number} failures errors in a row, this one included
 * @property {number | null} lastSuccessAt when the last poll worked (from `now`), or null if none has
 */

/**
 * @template T
 * @typedef {object} PollerOptions
 * @property {() => Promise<T>} fetch one request
 * @property {(result: T) => void} onResult called with each reply that isn't stale
 * @property {(error: unknown, info: PollErrorInfo) => void} [onError]
 * @property {number} [intervalMs]
 * @property {number[]} [backoffMs]
 * @property {() => number} [now]
 * @property {(fn: () => void, ms: number) => any} [setTimer]
 * @property {(id: any) => void} [clearTimer]
 */

/**
 * @typedef {object} Poller
 * @property {() => void} start polls at once, then keeps polling until stop()
 * @property {() => void} stop drops any reply still on its way
 * @property {() => void} pollNow polls at once if running; a reply still on its way is then dropped
 * @property {() => boolean} isRunning
 */

/**
 * @template T
 * @param {PollerOptions<T>} opts
 * @returns {Poller}
 */
export function createPoller({
  fetch,
  onResult,
  onError = () => {},
  intervalMs = POLL_INTERVAL_MS,
  backoffMs = ERROR_BACKOFF_MS,
  now = Date.now,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
}) {
  let running = false;
  let seq = 0; // bumped by each poll and by stop(), so only the newest request's reply counts
  let timer = /** @type {any} */ (null);
  let failures = 0;
  /** @type {number | null} */
  let lastSuccessAt = null;

  const clear = () => {
    if (timer != null) clearTimer(timer);
    timer = null;
  };

  const schedule = () => {
    clear();
    timer = setTimer(poll, nextDelay(failures, intervalMs, backoffMs));
  };

  async function poll() {
    if (!running) return;
    clear();
    const mine = ++seq;
    /** @type {{ ok: true, value: T } | { ok: false, error: unknown }} */
    let outcome;
    try {
      outcome = { ok: true, value: await fetch() };
    } catch (error) {
      outcome = { ok: false, error };
    }
    if (!running || mine !== seq) return; // stopped, or a newer poll took over
    if (outcome.ok) {
      failures = 0;
      lastSuccessAt = now();
      // Scheduled first, so a callback that calls stop() or pollNow() has the last word.
      schedule();
      onResult(outcome.value);
    } else {
      failures += 1;
      schedule();
      onError(outcome.error, { failures, lastSuccessAt });
    }
  }

  return {
    start() {
      running = true;
      failures = 0;
      lastSuccessAt = null;
      poll();
    },
    stop() {
      running = false;
      seq += 1;
      clear();
    },
    pollNow() {
      if (running) poll();
    },
    isRunning: () => running,
  };
}
