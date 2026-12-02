// Alerts for the moments of a trip that matter: a taxi is assigned, it is at the door, or no taxi was
// found. The page title always follows the trip. System notifications are strictly opt-in: only the
// Avisos button in the top bar turns them on, and only that press asks the browser for permission.
// No DOM here: app.js passes in the browser objects.
import { PHASE } from './trip.js';

/** @typedef {'assigned' | 'atDoor' | 'noTaxi'} AlertKind */
/** @typedef {'unsupported' | 'blocked' | 'on' | 'off'} AlertsState */

/**
 * The alert for a change of trip phase, or null. Only a change into a phase alerts, so a page that
 * opens on a taxi already at the door says nothing: the passenger is looking at it.
 * @param {string | null} previous the phase shown before, null on the first read
 * @param {string | null} phase the phase now
 * @returns {AlertKind | null}
 */
export function alertFor(previous, phase) {
  if (previous == null || previous === phase) return null;
  if (phase === PHASE.NO_TAXI) return 'noTaxi';
  if (phase === PHASE.AT_DOOR) return 'atDoor';
  // The first phase with a taxi, whichever one the first read after assignment lands on.
  if (ASSIGNED_PHASES.includes(phase) && !ASSIGNED_PHASES.includes(previous)) return 'assigned';
  return null;
}

// Phases after assignment and before the door.
/** @type {(string | null)[]} */
const ASSIGNED_PHASES = [PHASE.LOCATING, PHASE.APPROACHING, PHASE.ARRIVING];

/**
 * What the Avisos button shows.
 * @param {{ supported: boolean, permission: NotificationPermission | null, wanted: boolean }} s
 *   supported: the browser has notifications; permission: the browser's answer so far;
 *   wanted: the passenger turned alerts on with the button
 * @returns {AlertsState}
 */
export function alertsState({ supported, permission, wanted }) {
  if (!supported) return 'unsupported';
  if (permission === 'denied') return 'blocked';
  return wanted && permission === 'granted' ? 'on' : 'off';
}

/**
 * The page title for a phase: "A la porta · Green Wheel". The default title when there is no trip.
 * @param {string | null} phase
 * @param {(key: string) => string} t
 */
export function pageTitle(phase, t) {
  if (!phase) return DEFAULT_TITLE;
  const key = `title.${phase}`;
  const label = t(key);
  return label === key ? DEFAULT_TITLE : `${label} · Green Wheel`;
}

export const DEFAULT_TITLE = 'Green Wheel · Taxi';
