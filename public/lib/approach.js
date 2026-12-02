// The assigned car and its approach to the pickup: the plate as people read it, how long the
// assignment took, how far the taxi is and how old its last known position is. No DOM access here.
//
// The API sends the taxi's position as a growing trail (tracking, a LINESTRING) with no time per
// point. A new point arrived every 14 to 65 s on the one trip watched (median 48 s). So the age of a
// position is the time since this page saw the trail change, never a time from the server.
import { distanceMeters } from './geo.js';
import { t } from './i18n.js';

/** Without a new point for this long, the shown position counts as stale (the longest gap seen was 65 s). */
export const STALE_POSITION_MS = 90_000;

/** @typedef {[number, number]} LatLng */

/**
 * The plate grouped as it is printed on the car: "6754MSX" → "6754 MSX", "B1234XY" → "B 1234 XY".
 * Anything else is returned trimmed and in capitals.
 * @param {string | null | undefined} raw
 */
export function formatPlate(raw) {
  const plate = String(raw || '')
    .replace(/[\s-]+/g, '')
    .toUpperCase();
  const current = plate.match(/^(\d{4})([A-Z]{3})$/); // since 2000
  if (current) return `${current[1]} ${current[2]}`;
  const provincial = plate.match(/^([A-Z]{1,2})(\d{4})([A-Z]{1,2})$/); // before 2000
  if (provincial) return `${provincial[1]} ${provincial[2]} ${provincial[3]}`;
  return String(raw || '')
    .trim()
    .toUpperCase();
}

/**
 * The trail without points repeated one after another. The first point of a trail came twice.
 * @param {LatLng[]} pts
 * @returns {LatLng[]}
 */
export function cleanTrail(pts) {
  return pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]);
}

/**
 * A duration: "41 s", "2 min 41 s", "3 min", and from an hour on "1 h 5 min" (no seconds).
 * @param {number} ms
 */
export function formatWait(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total >= 3600) {
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    return m ? `${h} h ${m} min` : `${h} h`;
  }
  const min = Math.floor(total / 60);
  const sec = total % 60;
  if (!min) return `${sec} s`;
  return sec ? `${min} min ${sec} s` : `${min} min`;
}

/**
 * "Assignat a les 17:11 · 2 min 41 s després de reservar". Without a creation time, only the first half.
 * @param {string | null | undefined} createdAt @param {string | null | undefined} assignedAt
 * @param {{ locale?: string, timeZone?: string }} [options]
 * @returns {string} empty when the assignment time is unknown
 */
export function assignmentText(createdAt, assignedAt, { locale = 'ca', timeZone } = {}) {
  const assigned = new Date(assignedAt || '');
  if (!assignedAt || Number.isNaN(assigned.getTime())) return '';
  const time = assigned.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', timeZone });
  const text = t('vehicle.assignedAt', { time });
  const created = new Date(createdAt || '');
  if (!createdAt || Number.isNaN(created.getTime()) || assigned < created) return text;
  return `${text} · ${t('vehicle.assignedAfter', { wait: formatWait(assigned.getTime() - created.getTime()) })}`;
}

/**
 * A distance rounded the way people say it: 120 m → "100 m", 1,260 m → "1,3 km". No closer than 50 m.
 * @param {number} meters @param {string} [locale]
 */
export function roughDistance(meters, locale = 'ca') {
  const step = meters < 300 ? 50 : 100;
  const rounded = Math.max(step, Math.round(meters / step) * step);
  if (rounded < 1000) return `${rounded} m`;
  const km = Math.round(meters / 100) / 10;
  return `${km.toLocaleString(locale, { maximumFractionDigits: 1 })} km`;
}

/**
 * "A uns 100 m": how far the taxi's last point is from the pickup. Empty without both. Whether the
 * taxi is arriving is the phase's job (tripPhase in trip.js), not this text's.
 * @param {LatLng[]} trail @param {LatLng | null} pickup @param {string} [locale]
 */
export function approachText(trail, pickup, locale = 'ca') {
  const last = trail[trail.length - 1];
  if (!last || !pickup) return '';
  return t('approach.distance', { distance: roughDistance(distanceMeters(last, pickup), locale) });
}

/**
 * When this page first saw the taxi's current position.
 * @typedef {object} PositionSeen
 * @property {string} key  the last point, to tell when it moves
 * @property {number} at  ms timestamp
 * @property {boolean} exact  false until the page has seen the position change: at first sight (a reload,
 *   a resume) the point may already be old, so its age is a lower bound
 */

/**
 * Updates when the last position was seen. A trail that hasn't moved keeps its time.
 * @param {PositionSeen | null} previous @param {LatLng[]} trail @param {number} now
 * @returns {PositionSeen | null}
 */
export function notePosition(previous, trail, now) {
  const last = trail[trail.length - 1];
  if (!last) return null;
  const key = `${last[0]},${last[1]}`;
  if (previous?.key === key) return previous;
  return { key, at: now, exact: previous != null };
}

/** @param {PositionSeen | null} seen @param {number} now */
export function isPositionStale(seen, now) {
  return Boolean(seen && now - seen.at >= STALE_POSITION_MS);
}

/**
 * "Posició de fa ~40 s" (in tens of seconds, then minutes). A first sight says "o més".
 * @param {PositionSeen | null} seen @param {number} now
 */
export function positionAgeText(seen, now) {
  if (!seen) return '';
  const sec = Math.max(0, (now - seen.at) / 1000);
  if (seen.exact && sec < 10) return t('approach.ageNow');
  // Tens of seconds up to 50 s, so 55 s reads "1 min" rather than "60 s".
  const age = sec < 55 ? `${Math.max(10, Math.round(sec / 10) * 10)} s` : `${Math.max(1, Math.round(sec / 60))} min`;
  return t(seen.exact ? 'approach.age' : 'approach.ageAtLeast', { age });
}
