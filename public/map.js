// Leaflet drawing: OpenStreetMap tiles, the planned route, live taxi tracking and past trips.
// Leaflet is loaded from a <script> tag as the global L. Each function takes the layers it replaces
// and returns the new ones, so the caller owns all map state.
import { cleanTrail } from './lib/approach.js';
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
 * The live taxi on the booking map.
 * @typedef {object} TrackingLayers
 * @property {any} car  the taxi marker
 * @property {any} trail  its trail
 * @property {string | null} wkt  the trail last drawn, so an unchanged one isn't redrawn
 * @property {boolean} follow  keep the taxi and the pickup in view; false once the user moves the map
 */

/** @returns {TrackingLayers} */
export function noTracking() {
  return { car: null, trail: null, wkt: null, follow: true };
}

/** Removes the taxi and its trail. @param {TrackingLayers} layers @returns {TrackingLayers} */
export function clearTracking(layers) {
  layers.car?.remove();
  layers.trail?.remove();
  return noTracking();
}

// True while this module moves the map, so the move isn't taken for the user's.
let movingMap = false;

/** @param {() => void} move */
function moveMap(move) {
  movingMap = true;
  try {
    move();
  } finally {
    movingMap = false;
  }
}

// Keys Leaflet's keyboard handler pans with. Its pans fire no dragstart (its zooms fire zoomstart).
const PAN_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

/**
 * Calls onUserMove when the user drags, zooms or pans the map with the keyboard, not when this
 * module moves it.
 * @param {any} map @param {() => void} onUserMove
 */
export function watchUserMoves(map, onUserMove) {
  const handler = () => {
    if (!movingMap) onUserMove();
  };
  map.on('dragstart', handler);
  map.on('zoomstart', handler);
  map.getContainer().addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
    // Like Leaflet, ignore keys pressed with a modifier.
    if (!e.altKey && !e.ctrlKey && !e.metaKey && PAN_KEYS.includes(e.key)) handler();
  });
}

/**
 * Shows the taxi and, when known, the pickup. Without the pickup, centres on the taxi.
 * @param {any} map @param {TrackingLayers} layers @param {[number, number] | null} pickup
 */
export function centerOnTaxi(map, layers, pickup) {
  if (!map || !layers.car) return;
  const car = layers.car.getLatLng();
  moveMap(() => {
    if (pickup) map.fitBounds(L.latLngBounds([car, pickup]), { padding: [40, 40], maxZoom: 17, animate: false });
    else map.setView(car, Math.max(map.getZoom(), 15), { animate: false });
  });
}

/**
 * Shows the taxi's last tracked position and its trail, redrawn only when the trail changed. Without
 * points, the layers stay as they are. While following, fits the taxi and the pickup in view.
 * @param {any} map @param {TrackingLayers} layers @param {string | null | undefined} wkt
 * @param {{ pickup?: [number, number] | null, fit?: boolean }} [options] fit: move the map while following
 * @returns {TrackingLayers}
 */
export function drawTracking(map, layers, wkt, { pickup = null, fit = false } = {}) {
  const pts = cleanTrail(parseLineString(wkt));
  if (!map || !pts.length || wkt === layers.wkt) return layers;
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
  const next = { ...layers, car, trail, wkt: wkt || null };
  if (fit && next.follow) centerOnTaxi(map, next, pickup);
  return next;
}

/** Dims the taxi when its position is old. @param {TrackingLayers} layers @param {boolean} stale */
export function setTaxiStale(layers, stale) {
  layers.car?.getElement()?.classList.toggle('stale', stale);
}

/**
 * A "Centra el taxi" button on the map. It starts hidden: the caller toggles its hidden class.
 * @param {any} map @param {() => void} onClick
 * @returns {HTMLButtonElement}
 */
export function addCenterControl(map, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'map-center-btn hidden';
  button.dataset.i18n = 'map.centerTaxi'; // so translatePage updates it
  button.textContent = t('map.centerTaxi');
  const Control = L.Control.extend({
    onAdd: () => {
      L.DomEvent.disableClickPropagation(button);
      return button;
    },
  });
  new Control({ position: 'topright' }).addTo(map);
  button.addEventListener('click', onClick);
  return button;
}

/**
 * Draws the real GPS trail of a finished or cancelled trip in el, plus the planned route.
 * @param {HTMLElement} el @param {any} previous the trip map to replace, if any
 * @param {import('./lib/model.js').Booking} booking
 * @returns {any} the new map, or previous when there is nothing to draw
 */
export function drawTripMap(el, previous, booking) {
  const gps = cleanTrail(parseLineString(booking.tracking));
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
