import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatElapsed,
  LONG_SEARCH_SECONDS,
  searchDuration,
  searchHintKey,
  searchSeconds,
} from '../public/lib/search.js';

const CREATED = '2026-12-02T15:58:33.000Z';
const at = (iso) => Date.parse(iso);

test('searchSeconds: counts from the booking creation time', () => {
  assert.equal(searchSeconds(CREATED, null, at('2026-12-02T16:00:38.400Z')), 125);
});

test('searchSeconds: falls back to when the page first saw the booking', () => {
  const seen = at('2026-12-02T16:00:00Z');
  assert.equal(searchSeconds(null, seen, seen + 61_000), 61);
  assert.equal(searchSeconds('not a date', seen, seen + 5_000), 5);
});

test('searchSeconds: never negative when the device clock is behind the server', () => {
  assert.equal(searchSeconds(CREATED, null, at(CREATED) - 4_000), 0);
});

test('searchSeconds: null without any start time', () => {
  assert.equal(searchSeconds(null, null, Date.now()), null);
});

test('formatElapsed: minutes and padded seconds, hours past an hour', () => {
  assert.equal(formatElapsed(0), '0:00');
  assert.equal(formatElapsed(125), '2:05');
  assert.equal(formatElapsed(3725), '1:02:05');
});

test('searchHintKey: the wording changes at 3 minutes, not before', () => {
  assert.equal(LONG_SEARCH_SECONDS, 180);
  assert.equal(searchHintKey(null), 'wait.hint');
  assert.equal(searchHintKey(161), 'wait.hint'); // the 2 min 41 s assignment seen on 2 December
  assert.equal(searchHintKey(179), 'wait.hint');
  assert.equal(searchHintKey(180), 'wait.hintLong');
});

test('searchDuration: from creation to cancellation, by the server clock', () => {
  assert.equal(searchDuration(CREATED, '2026-12-02T16:01:58.000Z'), 205);
  assert.equal(searchDuration(CREATED, null), null);
  assert.equal(searchDuration('2026-12-02T16:01:58.000Z', CREATED), null);
});
