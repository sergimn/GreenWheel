import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distanceMeters } from '../public/lib/geo.js';

test('distanceMeters: haversine distance in metres', () => {
  assert.equal(distanceMeters([41.379, 2.1404], [41.379, 2.1404]), 0);
  // 0.001 degrees of latitude is about 111 m.
  assert.ok(Math.abs(distanceMeters([41.379, 2.1404], [41.38, 2.1404]) - 111.2) < 0.5);
  // Estació de Sants to Plaça de les Glòries, about 4.75 km in a straight line.
  const d = distanceMeters([41.379, 2.1404], [41.4036, 2.187]);
  assert.ok(d > 4700 && d < 4800, `${d}`);
});
