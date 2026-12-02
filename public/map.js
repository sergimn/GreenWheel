// Leaflet drawing: OpenStreetMap tiles, the planned route, live taxi tracking and past trips.
// Leaflet is loaded from a <script> tag as the global L. Each function takes the layers it replaces
// and returns the new ones, so the caller owns all map state.
import { parseLineString } from './lib/format.js';
import { t } from './lib/i18n.js';

export const BARCELONA = /** @type {[number, number]} */ ([41.3874, 2.1686]);

const COLORS = { route: '#1f8a4c', planned: '#7a8a80', trail: '#f2a900', end: '#b3261e' };

/** @param {any} map */
export function addOsmTiles(map) {
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors',
  }).addTo(map);
  return map;
}

/**
 * Draws the planned route of an estimate and zooms to it.
 * @param {any} map @param {any} previous the route layer to replace, if any
 * @param {string | null | undefined} wkt LINESTRING(lng lat, ...)
 * @returns {any} the new layer, or null when there is no route
 */
export function drawRoute(map, previous, wkt) {
  previous?.remove();
  const pts = parseLineString(wkt);
  if (pts.length < 2) return null;
  const line = L.polyline(pts, { color: COLORS.route, weight: 5 }).addTo(map);
  map.fitBounds(line.getBounds(), { padding: [30, 30] });
  return line;
}

/**
 * @typedef {{ car: any, trail: any }} TrackingLayers
 */

/** @returns {TrackingLayers} */
export function noTracking() {
  return { car: null, trail: null };
}

/** Removes the taxi and its trail. @param {TrackingLayers} layers @returns {TrackingLayers} */
export function clearTracking(layers) {
  layers.car?.remove();
  layers.trail?.remove();
  return noTracking();
}

/**
 * Shows the taxi's last tracked position and its trail. Without points, the layers stay as they are.
 * @param {any} map @param {TrackingLayers} layers @param {string | null | undefined} wkt
 * @returns {TrackingLayers}
 */
export function drawTracking(map, layers, wkt) {
  const pts = parseLineString(wkt);
  if (!map || !pts.length) return layers;
  const last = pts[pts.length - 1];
  layers.trail?.remove();
  const trail = L.polyline(pts, { color: COLORS.trail, weight: 4, dashArray: '6 6' }).addTo(map);
  let car = layers.car;
  if (car) {
    car.setLatLng(last);
  } else {
    car = L.marker(last, {
      icon: L.divIcon({ className: 'car-icon', html: '🚕', iconSize: [28, 28], iconAnchor: [14, 14] }),
      title: t('map.taxi'),
    }).addTo(map);
  }
  return { car, trail };
}

/**
 * Draws the real GPS trail of a finished or cancelled trip in el, plus the planned route.
 * @param {HTMLElement} el @param {any} previous the trip map to replace, if any
 * @param {import('./lib/model.js').Booking} booking
 * @returns {any} the new map, or previous when there is nothing to draw
 */
export function drawTripMap(el, previous, booking) {
  const gps = parseLineString(booking.tracking);
  const planned = parseLineString(booking.plannedRoute);
  if (gps.length < 2 && planned.length < 2) {
    el.textContent = t('history.noGps');
    return previous;
  }
  previous?.remove();
  const map = addOsmTiles(L.map(el));
  if (planned.length > 1) {
    L.polyline(planned, { color: COLORS.planned, weight: 3, dashArray: '4 6' }).addTo(map);
  }
  if (gps.length > 1) {
    L.polyline(gps, { color: COLORS.route, weight: 5 }).addTo(map);
  }
  const start = gps[0] || planned[0];
  const end = gps[gps.length - 1] || planned[planned.length - 1];
  L.circleMarker(start, { radius: 7, color: COLORS.route, fillColor: COLORS.route, fillOpacity: 1 })
    .bindTooltip(t('map.start'))
    .addTo(map);
  L.circleMarker(end, { radius: 7, color: COLORS.end, fillColor: COLORS.end, fillOpacity: 1 })
    .bindTooltip(t('map.end'))
    .addTo(map);
  map.fitBounds(L.latLngBounds([...gps, ...planned]), { padding: [20, 20] });
  return map;
}
