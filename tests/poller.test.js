import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPoller, ERROR_BACKOFF_MS, nextDelay, POLL_INTERVAL_MS, PollTimeoutError } from '../public/lib/poller.js';

// A manual clock: timers run only when the test advances time.
function fakeClock() {
  let time = 0;
  let nextId = 1;
  /** @type {Map<number, { at: number, fn: () => void }>} */
  const timers = new Map();
  return {
    now: () => time,
    setTimer: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { at: time + ms, fn });
      return id;
    },
    clearTimer: (id) => timers.delete(id),
    // Timers that never fire (the default request timeout in these tests) are left out.
    pending: () => [...timers.values()].map((t) => t.at - time).filter(Number.isFinite),
    async advance(ms) {
      const end = time + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        time = due[1].at;
        due[1].fn();
        await flush();
      }
      time = end;
    },
  };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

// A fetch whose replies the test settles by hand, in any order.
function manualFetch() {
  /** @type {{ resolve: (v: any) => void, reject: (e: any) => void }[]} */
  const calls = [];
  return {
    calls,
    fetch: () => new Promise((resolve, reject) => calls.push({ resolve, reject })),
  };
}

function setup(extra = {}) {
  const clock = fakeClock();
  const f = manualFetch();
  const results = [];
  const errors = [];
  const poller = createPoller({
    fetch: f.fetch,
    onResult: (r) => results.push(r),
    onError: (e, info) => errors.push({ e, ...info }),
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    timeoutMs: Infinity,
    ...extra,
  });
  return { clock, f, results, errors, poller };
}

test('nextDelay: the normal interval after a success, then 8, 16 and 30 s after errors', () => {
  assert.equal(nextDelay(0), POLL_INTERVAL_MS);
  assert.deepEqual(
    [1, 2, 3, 4, 10].map((n) => nextDelay(n)),
    [8000, 16000, 30000, 30000, 30000],
  );
  assert.deepEqual(ERROR_BACKOFF_MS, [8000, 16000, 30000]);
});

test('polls at once, and the next poll waits for the reply', async () => {
  const { clock, f, results, poller } = setup();
  poller.start();
  assert.equal(f.calls.length, 1);
  await clock.advance(60_000); // a slow reply: no second request meanwhile
  assert.equal(f.calls.length, 1);
  f.calls[0].resolve('a');
  await flush();
  assert.deepEqual(results, ['a']);
  assert.deepEqual(clock.pending(), [8000]);
  await clock.advance(8000);
  assert.equal(f.calls.length, 2);
});

test('errors back off 8, 16, 30, 30 s and report the last success', async () => {
  const { clock, f, errors, poller } = setup();
  poller.start();
  f.calls[0].resolve('ok');
  await flush();
  const okAt = clock.now();
  const waits = [];
  for (let i = 1; i <= 4; i++) {
    await clock.advance(clock.pending()[0]);
    f.calls[i].reject(new Error(`fail ${i}`));
    await flush();
    waits.push(clock.pending()[0]);
  }
  assert.deepEqual(waits, [8000, 16000, 30000, 30000]);
  assert.deepEqual(
    errors.map((e) => [e.failures, e.lastSuccessAt]),
    [
      [1, okAt],
      [2, okAt],
      [3, okAt],
      [4, okAt],
    ],
  );
});

test('a success after errors goes back to the normal interval', async () => {
  const { clock, f, poller } = setup();
  poller.start();
  f.calls[0].reject(new Error('x'));
  await flush();
  await clock.advance(8000);
  f.calls[1].reject(new Error('x'));
  await flush();
  assert.deepEqual(clock.pending(), [16000]);
  await clock.advance(16000);
  f.calls[2].resolve('back');
  await flush();
  assert.deepEqual(clock.pending(), [POLL_INTERVAL_MS]);
});

test('an error before any success reports lastSuccessAt as null', async () => {
  const { f, errors, poller } = setup();
  poller.start();
  f.calls[0].reject(new Error('offline'));
  await flush();
  assert.equal(errors[0].lastSuccessAt, null);
  assert.equal(errors[0].e.message, 'offline');
});

test('pollNow does nothing while a request is on its way', async () => {
  const { clock, f, results, poller } = setup();
  poller.start();
  poller.pollNow(); // e.g. pageshow and visibilitychange both fire while the first request is out
  assert.equal(f.calls.length, 1);
  f.calls[0].resolve('first');
  await flush();
  assert.deepEqual(results, ['first']);
  assert.deepEqual(clock.pending(), [8000]);
});

test('pollNow replaces the waiting timer', async () => {
  const { clock, f, poller } = setup();
  poller.start();
  f.calls[0].resolve(1);
  await flush();
  await clock.advance(3000);
  poller.pollNow();
  assert.equal(f.calls.length, 2);
  assert.deepEqual(clock.pending(), []);
  f.calls[1].resolve(2);
  await flush();
  assert.deepEqual(clock.pending(), [8000]);
});

test('stop drops a reply on its way and schedules nothing', async () => {
  const { clock, f, results, errors, poller } = setup();
  poller.start();
  poller.stop();
  f.calls[0].resolve('late');
  await flush();
  assert.deepEqual(results, []);
  assert.deepEqual(errors, []);
  assert.deepEqual(clock.pending(), []);
  poller.pollNow(); // ignored while stopped
  assert.equal(f.calls.length, 1);
  assert.equal(poller.isRunning(), false);
});

test('onResult can stop the poller, and no further poll is scheduled', async () => {
  const clock = fakeClock();
  const f = manualFetch();
  const poller = createPoller({
    fetch: f.fetch,
    onResult: () => poller.stop(),
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  poller.start();
  f.calls[0].resolve('final');
  await flush();
  assert.deepEqual(clock.pending(), []);
});

test('start after stop begins a fresh chain with no errors counted', async () => {
  const { clock, f, errors, poller } = setup();
  poller.start();
  f.calls[0].reject(new Error('x'));
  await flush();
  poller.stop();
  poller.start();
  f.calls[1].reject(new Error('y'));
  await flush();
  assert.equal(errors.at(-1).failures, 1);
  assert.deepEqual(clock.pending(), [8000]);
});

test('onError can stop the poller (a 403 or 404 ends the trip)', async () => {
  const clock = fakeClock();
  const f = manualFetch();
  const poller = createPoller({
    fetch: f.fetch,
    onResult: () => {},
    onError: () => poller.stop(),
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  poller.start();
  f.calls[0].reject(Object.assign(new Error('gone'), { status: 404 }));
  await flush();
  assert.deepEqual(clock.pending(), []);
});

test('an error arriving after stop is dropped', async () => {
  const { clock, f, errors, poller } = setup();
  poller.start();
  poller.stop();
  f.calls[0].reject(new Error('late'));
  await flush();
  assert.deepEqual(errors, []);
  assert.deepEqual(clock.pending(), []);
});

test('start while running begins a new chain and drops the old reply', async () => {
  const { clock, f, results, poller } = setup();
  poller.start();
  poller.start();
  assert.equal(f.calls.length, 2);
  f.calls[0].resolve('old');
  await flush();
  assert.deepEqual(results, []);
  f.calls[1].resolve('new');
  await flush();
  assert.deepEqual(results, ['new']);
  assert.deepEqual(clock.pending(), [8000]);
});

test('a throwing callback is logged and polling goes on', async (t) => {
  const logged = [];
  t.mock.method(console, 'error', (e) => logged.push(e));
  const { clock, f, poller } = setup({
    onResult: () => {
      throw new Error('render bug');
    },
  });
  poller.start();
  f.calls[0].resolve('x');
  await flush();
  assert.equal(logged[0].message, 'render bug');
  assert.deepEqual(clock.pending(), [8000]);
});

test('a request that never answers times out as an error and the chain goes on', async () => {
  const { clock, f, errors, poller } = setup({ timeoutMs: 20_000 });
  poller.start();
  assert.deepEqual(clock.pending(), [20_000]); // only the timeout
  await clock.advance(20_000);
  assert.equal(errors.length, 1);
  assert.ok(errors[0].e instanceof PollTimeoutError);
  assert.deepEqual(clock.pending(), [8000]);
  poller.pollNow(); // no longer blocked by the hung request
  assert.equal(f.calls.length, 2);
  f.calls[0].resolve('very late'); // the hung reply, if it ever comes, is dropped
  await flush();
  f.calls[1].resolve('fresh');
  await flush();
  assert.equal(errors.length, 1);
});
