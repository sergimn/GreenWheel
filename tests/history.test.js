import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tripLegendKey, tripLines } from '../public/lib/history.js';

const TRAIL = 'LINESTRING(2.1404 41.3790, 2.1600 41.3900)';
const ROUTE = 'LINESTRING(2.1404 41.3790, 2.1500 41.3850, 2.1600 41.3900)';

test('tripLines reads the GPS trail and the planned route as [lat, lng] points', () => {
  const lines = tripLines({ tracking: TRAIL, plannedRoute: ROUTE });
  assert.deepEqual(lines.gps, [
    [41.379, 2.1404],
    [41.39, 2.16],
  ]);
  assert.equal(lines.planned.length, 3);
});

test('tripLines drops a line with fewer than two distinct points', () => {
  const lines = tripLines({ tracking: 'LINESTRING(2.1404 41.3790, 2.1404 41.3790)', plannedRoute: null });
  assert.deepEqual(lines, { gps: [], planned: [] });
  assert.deepEqual(tripLines({}), { gps: [], planned: [] });
});

test('tripLegendKey names only the lines that are drawn', () => {
  assert.equal(tripLegendKey(tripLines({ tracking: TRAIL, plannedRoute: ROUTE })), 'history.legendBoth');
  assert.equal(tripLegendKey(tripLines({ tracking: TRAIL })), 'history.legendGps');
  assert.equal(tripLegendKey(tripLines({ plannedRoute: ROUTE })), 'history.legendPlanned');
});

test('tripLegendKey is empty without GPS or a planned route, so no map or legend is shown', () => {
  assert.equal(tripLegendKey(tripLines({ tracking: null, plannedRoute: null })), '');
});
