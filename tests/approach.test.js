import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STALE_POSITION_MS,
  approachText,
  assignmentText,
  cleanTrail,
  formatPlate,
  formatWait,
  isPositionStale,
  notePosition,
  positionAgeText,
  roughDistance,
} from '../public/lib/approach.js';

// Made-up points near Estació de Sants, not from a real booking.
const PICKUP = /** @type {[number, number]} */ ([41.379, 2.1404]);
const NEAR = /** @type {[number, number]} */ ([41.3792, 2.1405]); // about 24 m away
const FAR = /** @type {[number, number]} */ ([41.38, 2.1404]); // about 111 m away

test('formatPlate: groups current and pre-2000 Spanish plates', () => {
  assert.equal(formatPlate('1234BCD'), '1234 BCD');
  assert.equal(formatPlate('1234 bcd'), '1234 BCD');
  assert.equal(formatPlate('B1234XY'), 'B 1234 XY');
  assert.equal(formatPlate('GI-1234-A'), 'GI 1234 A');
  assert.equal(formatPlate(' TAXI 7 '), 'TAXI 7');
  assert.equal(formatPlate(null), '');
});

test('cleanTrail: drops points repeated one after another', () => {
  assert.deepEqual(cleanTrail([FAR, FAR, NEAR, NEAR, FAR]), [FAR, NEAR, FAR]);
  assert.deepEqual(cleanTrail([]), []);
});

test('formatWait: seconds, then minutes and seconds', () => {
  assert.equal(formatWait(41_000), '41 s');
  assert.equal(formatWait(161_000), '2 min 41 s');
  assert.equal(formatWait(180_000), '3 min');
  assert.equal(formatWait(-5), '0 s');
  assert.equal(formatWait(3_600_000), '1 h');
  assert.equal(formatWait(3_903_000), '1 h 5 min');
});

test('assignmentText: time of assignment and the wait since booking', () => {
  const opts = { timeZone: 'Europe/Madrid' };
  assert.equal(
    assignmentText('2026-12-02T16:08:55.000Z', '2026-12-02T16:11:36.000Z', opts),
    'Assignat a les 17:11 · 2 min 41 s després de reservar',
  );
  assert.equal(assignmentText(null, '2026-12-02T16:11:36.000Z', opts), 'Assignat a les 17:11');
  // A creation time after the assignment is wrong data: leave the wait out.
  assert.equal(assignmentText('2026-12-02T16:12:00.000Z', '2026-12-02T16:11:36.000Z', opts), 'Assignat a les 17:11');
  assert.equal(assignmentText('2026-12-02T16:08:55.000Z', null, opts), '');
  assert.equal(assignmentText(null, 'not a date', opts), '');
});

test('roughDistance: rounded the way people say it', () => {
  assert.equal(roughDistance(10), '50 m');
  assert.equal(roughDistance(111), '100 m');
  assert.equal(roughDistance(130), '150 m');
  assert.equal(roughDistance(640), '600 m');
  assert.equal(roughDistance(990), '1 km');
  assert.equal(roughDistance(1260), '1,3 km');
  assert.equal(roughDistance(4000), '4 km');
});

test('approachText: the distance from the last point to the pickup', () => {
  assert.equal(approachText([NEAR, FAR], PICKUP), 'A uns 100 m');
  assert.equal(approachText([FAR, NEAR], PICKUP), 'A uns 50 m');
  assert.equal(approachText([], PICKUP), '');
  assert.equal(approachText([FAR], null), '');
});

test('notePosition: keeps the time until the last point moves', () => {
  assert.equal(notePosition(null, [], 0), null);
  const first = notePosition(null, [FAR, FAR], 1000);
  assert.deepEqual(first, { key: `${FAR[0]},${FAR[1]}`, at: 1000, exact: false });
  assert.equal(notePosition(first, [FAR, FAR], 9000), first);
  const moved = notePosition(first, [FAR, NEAR], 50_000);
  assert.deepEqual(moved, { key: `${NEAR[0]},${NEAR[1]}`, at: 50_000, exact: true });
});

test('positionAgeText and isPositionStale', () => {
  const seen = { key: 'k', at: 0, exact: true };
  assert.equal(positionAgeText(null, 0), '');
  assert.equal(positionAgeText(seen, 4000), 'Posició actualitzada ara');
  assert.equal(positionAgeText(seen, 38_000), 'Posició de fa ~40 s');
  assert.equal(positionAgeText(seen, 150_000), 'Posició de fa ~3 min');
  assert.equal(positionAgeText(seen, 54_000), 'Posició de fa ~50 s');
  assert.equal(positionAgeText(seen, 57_000), 'Posició de fa ~1 min');
  // At first sight the point may already be old.
  assert.equal(positionAgeText({ ...seen, exact: false }, 2000), 'Posició de fa 10 s o més');
  assert.equal(isPositionStale(seen, STALE_POSITION_MS - 1), false);
  assert.equal(isPositionStale(seen, STALE_POSITION_MS), true);
  assert.equal(isPositionStale(null, 1e9), false);
});
