// Small geometry helpers for tracking. Points are Leaflet-style [lat, lng] pairs.

const EARTH_RADIUS_M = 6371008.8;

/**
 * Great-circle distance in metres (haversine).
 * @param {[number, number]} a
 * @param {[number, number]} b
 */
export function distanceMeters(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad;
  const dLng = (b[1] - a[1]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}
