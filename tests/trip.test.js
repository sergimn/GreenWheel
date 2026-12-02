import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeBooking, STATUS } from '../public/lib/model.js';
import { MESSAGES } from '../public/lib/strings.js';
import {
  ARRIVING_EXIT_RADIUS_M,
  ARRIVING_RADIUS_M,
  PHASE,
  phaseStep,
  STEPS,
  stepStates,
  tripPhase,
  tripStatus,
} from '../public/lib/trip.js';

// Made-up bookings shaped like GET /booking/{id}: a pickup at Estació de Sants and a taxi coming.
// No real person's data: see "Tests" in CLAUDE.md.
const PICKUP = { origenX: '2.1404', origenY: '41.3790' };
const FAR = 'LINESTRING(2.1392 41.3784,2.1392 41.3784)'; // about 120 m away, the first point sent twice
const NEAR = 'LINESTRING(2.1392 41.3784,2.1402 41.3789)'; // about 20 m away

/** @param {Record<string, unknown>} raw */
const phaseOf = (raw) => tripPhase(normalizeBooking({ ...PICKUP, ...raw }));

test('tripPhase: every code seen while waiting for a taxi is "searching"', () => {
  for (const code of [STATUS.PENDING, STATUS.INTEGRATED, STATUS.ACCEPTED, STATUS.SEARCHING, STATUS.AWAITING_IMPORT]) {
    assert.equal(phaseOf({ estat: code }), PHASE.SEARCHING, `code ${code}`);
  }
  // A numeric string is read as its number (normalizeBooking does it).
  assert.equal(phaseOf({ estat: '1.0' }), PHASE.SEARCHING);
  assert.equal(phaseOf({ estat: STATUS.PAYMENT_PENDING }), PHASE.PAYMENT_PENDING);
});

test('tripPhase: a taxi on the way is located, approaching, then arriving near the pickup', () => {
  const assigned = { estat: 2, dataAssignacio: '2026-12-01T10:00:00Z' };
  assert.equal(phaseOf({ ...assigned, tracking: null }), PHASE.LOCATING);
  assert.equal(phaseOf({ ...assigned, tracking: '' }), PHASE.LOCATING);
  assert.equal(phaseOf({ ...assigned, tracking: FAR }), PHASE.APPROACHING);
  assert.equal(phaseOf({ ...assigned, tracking: NEAR }), PHASE.ARRIVING);
  // Without a pickup there is no distance, so it stays "approaching".
  assert.equal(tripPhase(normalizeBooking({ ...assigned, tracking: NEAR })), PHASE.APPROACHING);
});

test('tripPhase: at the door, on board, finished', () => {
  assert.equal(phaseOf({ estat: 3, tracking: NEAR }), PHASE.AT_DOOR);
  assert.equal(phaseOf({ estat: 4, tracking: NEAR }), PHASE.ON_BOARD);
  assert.equal(phaseOf({ estat: 5, tracking: NEAR }), PHASE.FINISHED);
});

test('tripPhase: a cancellation before any taxi was assigned is "no taxi"', () => {
  // As recorded when no taxi was free: status 6, no assignment and no reason given.
  assert.equal(phaseOf({ estat: 6, dataAssignacio: null, motiuCancelacio: null }), PHASE.NO_TAXI);
  assert.equal(phaseOf({ estat: 6, dataAssignacio: '2026-12-01T10:00:00Z' }), PHASE.CANCELLED);
  assert.equal(phaseOf({ estat: STATUS.PAYMENT_CANCELLED }), PHASE.PAYMENT_CANCELLED);
});

test('tripPhase: missing or unknown codes are "unknown"', () => {
  assert.equal(phaseOf({}), PHASE.UNKNOWN);
  assert.equal(phaseOf({ estat: 7 }), PHASE.UNKNOWN);
  assert.equal(phaseOf({ estat: 'x' }), PHASE.UNKNOWN);
});

test('phaseStep: the stepper follows the phases and hides for cancellations', () => {
  assert.deepEqual([...STEPS], ['searching', 'assigned', 'atDoor', 'onBoard', 'finished']);
  assert.equal(phaseStep(PHASE.SEARCHING), 0);
  assert.equal(phaseStep(PHASE.LOCATING), 1);
  assert.equal(phaseStep(PHASE.APPROACHING), 1);
  assert.equal(phaseStep(PHASE.ARRIVING), 1);
  assert.equal(phaseStep(PHASE.AT_DOOR), 2);
  assert.equal(phaseStep(PHASE.ON_BOARD), 3);
  assert.equal(phaseStep(PHASE.FINISHED), 4);
  for (const p of [PHASE.NO_TAXI, PHASE.CANCELLED, PHASE.PAYMENT_CANCELLED, PHASE.UNKNOWN]) {
    assert.equal(phaseStep(p), -1, p);
  }
});

test('tripStatus: the headline names the phase, adds the car once assigned, and flags urgent ones', () => {
  const car = { marca: 'Toyota', matricula: '1234ABC' };
  assert.deepEqual(tripStatus(normalizeBooking({ ...PICKUP, estat: 1 })), {
    phase: PHASE.SEARCHING,
    text: 'Cercant un taxi',
    urgent: false,
  });
  assert.equal(
    tripStatus(normalizeBooking({ ...PICKUP, ...car, estat: 2, tracking: FAR })).text,
    'El taxi és de camí — Toyota · 1234ABC',
  );
  const here = tripStatus(normalizeBooking({ ...PICKUP, ...car, estat: 3 }));
  assert.equal(here.text, 'El taxi és a la porta — Toyota · 1234ABC');
  assert.equal(here.urgent, true);
  const noTaxi = tripStatus(normalizeBooking({ ...PICKUP, estat: 6 }));
  assert.equal(noTaxi.text, "No s'ha assignat cap taxi. La reserva s'ha cancel·lat.");
  assert.equal(noTaxi.urgent, true);
  // Codes this app doesn't know keep showing the code, as before.
  assert.equal(tripStatus(normalizeBooking({ estat: 7 })).text, 'Estat 7');
});

test('tripStatus: every phase but "unknown" has a headline text', () => {
  for (const phase of Object.values(PHASE)) {
    if (phase !== PHASE.UNKNOWN)
      assert.ok(`phase.${phase}` in MESSAGES.ca, `phase.${phase} is missing from strings.js`);
  }
});

test('tripPhase: an arriving taxi stays arriving until it is clearly away', () => {
  const at = (/** @type {string} */ wkt) => normalizeBooking({ ...PICKUP, estat: 2, tracking: wkt });
  const point = (/** @type {number} */ metresSouth) =>
    `LINESTRING(2.1404 ${(41.379 - metresSouth / 111195).toFixed(6)})`;
  assert.equal(tripPhase(at(point(56)), PHASE.APPROACHING), PHASE.APPROACHING);
  assert.equal(tripPhase(at(point(46)), PHASE.APPROACHING), PHASE.ARRIVING);
  // Back out to 56 m, then 90 m: still arriving. Past 100 m it is approaching again.
  assert.equal(tripPhase(at(point(56)), PHASE.ARRIVING), PHASE.ARRIVING);
  assert.equal(tripPhase(at(point(ARRIVING_EXIT_RADIUS_M - 10)), PHASE.ARRIVING), PHASE.ARRIVING);
  assert.equal(tripPhase(at(point(ARRIVING_EXIT_RADIUS_M + 10)), PHASE.ARRIVING), PHASE.APPROACHING);
  assert.ok(ARRIVING_EXIT_RADIUS_M > ARRIVING_RADIUS_M);
});

test('tripPhase: a reply without a position keeps the last located phase', () => {
  const noPosition = normalizeBooking({ ...PICKUP, estat: 2, tracking: null });
  assert.equal(tripPhase(noPosition, PHASE.APPROACHING), PHASE.APPROACHING);
  assert.equal(tripPhase(noPosition, PHASE.ARRIVING), PHASE.ARRIVING);
  assert.equal(tripPhase(noPosition, PHASE.LOCATING), PHASE.LOCATING);
  assert.equal(tripPhase(noPosition, PHASE.SEARCHING), PHASE.LOCATING);
});

test('stepStates: steps before the current one are done, the last one is done when reached', () => {
  assert.deepEqual(stepStates(0), ['current', 'todo', 'todo', 'todo', 'todo']);
  assert.deepEqual(stepStates(2), ['done', 'done', 'current', 'todo', 'todo']);
  assert.deepEqual(stepStates(4), ['done', 'done', 'done', 'done', 'done']);
  assert.deepEqual(stepStates(-1), ['todo', 'todo', 'todo', 'todo', 'todo']);
});

test('tripStatus: an unknown code still shows the car, as the plain status line did', () => {
  assert.equal(
    tripStatus(normalizeBooking({ estat: 7, marca: 'Toyota', matricula: '1234ABC' })).text,
    'Estat 7 — Toyota · 1234ABC',
  );
});
