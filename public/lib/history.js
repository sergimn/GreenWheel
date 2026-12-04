// A past trip in the history detail: which lines its map can draw and the legend that names them.
// No DOM access here.
import { cleanTrail } from './approach.js';
import { parseLineString } from './format.js';

/** @typedef {[number, number]} LatLng */

/**
 * The lines a past trip's map draws: the real GPS trail and the planned route. A line needs at least
 * two points, so a shorter one comes back empty.
 * @param {{ tracking?: string | null, plannedRoute?: string | null }} booking
 * @returns {{ gps: LatLng[], planned: LatLng[] }}
 */
export function tripLines(booking) {
  const gps = cleanTrail(parseLineString(booking.tracking));
  const planned = parseLineString(booking.plannedRoute);
  return { gps: gps.length > 1 ? gps : [], planned: planned.length > 1 ? planned : [] };
}

/**
 * The strings.js key of the legend under the trip's map, naming only the lines it draws.
 * @param {{ gps: LatLng[], planned: LatLng[] }} lines
 * @returns {string} empty when there is nothing to draw, so neither legend nor map is shown
 */
export function tripLegendKey({ gps, planned }) {
  if (gps.length && planned.length) return 'history.legendBoth';
  if (gps.length) return 'history.legendGps';
  if (planned.length) return 'history.legendPlanned';
  return '';
}
