// The passenger's view of a booking. The API's status codes are dispatch states ("integrated",
// "accepted"…); a passenger needs phases: still searching, a taxi is coming, it's here, on board.
// No DOM access.
import { parseLineString } from './format.js';
import { distanceMeters } from './geo.js';
import { t, statusLabel } from './i18n.js';
import { STATUS } from './model.js';

/** @typedef {import('./model.js').Booking} Booking */

/** Passenger phases, as returned by tripPhase. */
export const PHASE = Object.freeze({
  SEARCHING: 'searching',
  PAYMENT_PENDING: 'paymentPending',
  LOCATING: 'locating', // a taxi is assigned, its position is not known yet
  APPROACHING: 'approaching',
  ARRIVING: 'arriving', // still status 2, but the last position is next to the pickup
  AT_DOOR: 'atDoor',
  ON_BOARD: 'onBoard',
  FINISHED: 'finished',
  NO_TAXI: 'noTaxi', // cancelled before any taxi was assigned
  CANCELLED: 'cancelled', // cancelled after a taxi was assigned
  PAYMENT_CANCELLED: 'paymentCancelled',
  UNKNOWN: 'unknown',
});

/** @typedef {typeof PHASE[keyof typeof PHASE]} Phase */

/**
 * Within this distance of the pickup, a taxi still "on the way" is shown as arriving. In the
 * recorded trips, the taxi's last point was 12 to 18 m from the pickup once it stopped there.
 */
export const ARRIVING_RADIUS_M = 50;

// Codes the API uses while a booking waits for a taxi. Only 0 and 1 have been seen.
/** @type {readonly number[]} */
const SEARCH_CODES = [STATUS.PENDING, STATUS.INTEGRATED, STATUS.ACCEPTED, STATUS.SEARCHING, STATUS.AWAITING_IMPORT];

/**
 * The phase a booking is in, for the passenger.
 * @param {Pick<Booking, 'status' | 'tracking' | 'pickup' | 'assignedAt'>} b
 * @returns {Phase}
 */
export function tripPhase(b) {
  const code = b.status == null ? null : Number(b.status);
  if (code == null || Number.isNaN(code)) return PHASE.UNKNOWN;
  if (SEARCH_CODES.includes(code)) return PHASE.SEARCHING;
  switch (code) {
    case STATUS.PAYMENT_PENDING:
      return PHASE.PAYMENT_PENDING;
    case STATUS.ON_THE_WAY: {
      const pts = parseLineString(b.tracking);
      const last = pts.at(-1);
      if (!last) return PHASE.LOCATING;
      if (b.pickup && distanceMeters(last, b.pickup) <= ARRIVING_RADIUS_M) return PHASE.ARRIVING;
      return PHASE.APPROACHING;
    }
    case STATUS.AT_THE_DOOR:
      return PHASE.AT_DOOR;
    case STATUS.ON_BOARD:
      return PHASE.ON_BOARD;
    case STATUS.FINISHED:
      return PHASE.FINISHED;
    case STATUS.CANCELLED:
      return b.assignedAt ? PHASE.CANCELLED : PHASE.NO_TAXI;
    case STATUS.PAYMENT_CANCELLED:
      return PHASE.PAYMENT_CANCELLED;
    default:
      return PHASE.UNKNOWN;
  }
}

/** The stepper's steps, in order. */
export const STEPS = Object.freeze(['searching', 'assigned', 'atDoor', 'onBoard', 'finished']);

/** @type {Partial<Record<Phase, number>>} */
const STEP_OF = {
  [PHASE.SEARCHING]: 0,
  [PHASE.PAYMENT_PENDING]: 0,
  [PHASE.LOCATING]: 1,
  [PHASE.APPROACHING]: 1,
  [PHASE.ARRIVING]: 1,
  [PHASE.AT_DOOR]: 2,
  [PHASE.ON_BOARD]: 3,
  [PHASE.FINISHED]: 4,
};

/**
 * The index in STEPS of the current step, or -1 when the stepper doesn't apply (cancellations,
 * unknown codes).
 * @param {Phase} phase
 */
export function phaseStep(phase) {
  return STEP_OF[phase] ?? -1;
}

// Moments the passenger has to act on, or that end the trip: announced at once to screen readers.
/** @type {readonly Phase[]} */
const URGENT = [PHASE.ARRIVING, PHASE.AT_DOOR, PHASE.FINISHED, PHASE.NO_TAXI, PHASE.CANCELLED, PHASE.PAYMENT_CANCELLED];

/**
 * What the booking screen says for a booking: the headline, its phase and whether it is urgent.
 * @param {Pick<Booking, 'status' | 'tracking' | 'pickup' | 'assignedAt' | 'vehicle'>} b
 * @returns {{ phase: Phase, text: string, urgent: boolean }}
 */
export function tripStatus(b) {
  const phase = tripPhase(b);
  const headline = phase === PHASE.UNKNOWN ? statusLabel(b.status) : t(`phase.${phase}`);
  const showsVehicle = phaseStep(phase) >= 1 || phase === PHASE.CANCELLED;
  const text = showsVehicle && b.vehicle ? `${headline} — ${b.vehicle}` : headline;
  return { phase, text, urgent: URGENT.includes(phase) };
}
