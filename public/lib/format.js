// Pure helpers used by the UI. No DOM access here, so they can be unit tested.

// Same rule as the official app's DistanceFormatter: values >= 1 are km, otherwise metres.
/** @param {number | string} raw @param {string} [locale] */
export function formatDistance(raw, locale = 'ca') {
  const n = +raw;
  if (n >= 1) return `${n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} km`;
  return `${+String(raw).split('.')[1]} m`;
}

/** @param {{ closedPrice: boolean, price?: number | string | null, priceRange: [number, number] | null }} s */
export function formatPrice(s) {
  if (s.closedPrice) return `${s.price} €`;
  const [a, b] = s.priceRange || [];
  return `${a} – ${b} €`;
}

/** @param {string | null | undefined} iso @param {string} [locale] */
export function formatDate(iso, locale = 'ca') {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' });
}

// First candidate the app supports, otherwise the first supported locale.
/** @param {string[]} supported @param {...(string | null | undefined)} candidates @returns {string} */
export function resolveLocale(supported, ...candidates) {
  return candidates.find((c) => c != null && supported.includes(c)) ?? supported[0];
}

// Boxes are left,top,right,bottom in lng,lat. The city box is searched first, then the metro area.
export const CITY_BOX = '2.05,41.48,2.23,41.31';
export const METRO_BOX = '1.7,41.8,2.5,41.1';

// bounded: only results inside the box. Otherwise results inside the box are listed first.
// addressdetails: each result carries its street, number and city apart, for the short address.
/** @param {string} q @param {string} [viewbox] @param {boolean} [bounded] */
export function nominatimSearchUrl(q, viewbox = METRO_BOX, bounded = false) {
  const params = new URLSearchParams({
    format: 'json',
    addressdetails: '1',
    limit: '5',
    viewbox,
    bounded: bounded ? '1' : '0',
    q,
  });
  return `https://nominatim.openstreetmap.org/search?${params}`;
}

// layer=address: the nearest address point, street or square (a suburb or town when none is near).
// Without it the nearest thing of any kind answers, often a bench, a parking or a shop with no
// house number, hiding the door next to it.
/** @param {number} lat @param {number} lng */
export function nominatimReverseUrl(lat, lng) {
  const params = new URLSearchParams({
    format: 'json',
    addressdetails: '1',
    layer: 'address',
    lat: String(lat),
    lon: String(lng),
  });
  return `https://nominatim.openstreetmap.org/reverse?${params}`;
}

// Joins result lists in order, keeping the first copy of each OSM object. place_id is not stable
// across queries, so the same object can come back with a different place_id.
/**
 * @template {{ osm_type: string, osm_id: number | string }} T
 * @param {...T[]} lists
 * @returns {T[]}
 */
export function mergeSearchHits(...lists) {
  const seen = new Set();
  const merged = [];
  for (const hit of lists.flat()) {
    const key = `${hit.osm_type}/${hit.osm_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(hit);
  }
  return merged;
}

/** @param {string | null | undefined} a */
export function shortAddress(a) {
  if (!a) return '—';
  return a.length > 45 ? `${a.slice(0, 42)}…` : a;
}

// The API says "Destino no facilitado" (the driver sees "Destino no facilitado, N/A") when the
// passenger gave no destination. A booking sent with no destination (see NO_DESTINATION in
// booking.js) may come back with none at all.
/** @param {{ destiAddress?: string | null }} b a booking as the API sends it */
export function hasPlannedRoute(b) {
  const address = String(b.destiAddress || '')
    .trim()
    .toLowerCase();
  return address !== '' && address !== 'n/a' && !address.startsWith('destino no facilitado');
}

// Words that name only the city or the country, not a place in it.
const PLACE_WORDS = new Set(['bcn', 'barcelona', 'españa', 'espanya', 'spain', 'espagne', 'catalunya', 'cataluña']);

// True when an address names only the city, like "bcn, España" from a phone booking: it counts as a
// destination, but its point is the city centre, so a route to it would be made up.
/** @param {string | null | undefined} a */
export function isVagueAddress(a) {
  const parts = String(a || '')
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  return parts.every((p) => PLACE_WORDS.has(p));
}

// Parses a LINESTRING(lng lat, ...) into Leaflet [lat, lng] pairs.
/** @param {string | null | undefined} wkt @returns {[number, number][]} */
export function parseLineString(wkt) {
  const nums = [...String(wkt || '').matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => +m[0]);
  /** @type {[number, number][]} */
  const pts = [];
  for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i + 1], nums[i]]);
  return pts;
}

/** @param {unknown} s */
export function escapeHtml(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) =>
      /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  );
}

// Only the fields needed to sign in again. No personal data.
/**
 * @param {{ access_token: string, refresh_token?: string, token_type: string, userId: number | string }} s
 */
export function exportableSession(s) {
  return { access_token: s.access_token, refresh_token: s.refresh_token, token_type: s.token_type, userId: s.userId };
}

// A price quote is only valid for the exact points it was asked for. Points are { x, y } strings.
// A quote with no destination (the passenger tells the driver) is valid only while there is none.
/**
 * @typedef {{ x: string, y: string }} XY
 * @param {{ origin: XY, destination: XY | null } | null} quote
 * @param {XY | null} origin
 * @param {XY | null} destination
 */
export function quoteMatches(quote, origin, destination) {
  if (!quote || !origin) return false;
  const same = (/** @type {XY | null} */ a, /** @type {XY | null} */ b) =>
    a && b ? a.x === b.x && a.y === b.y : !a && !b;
  return same(quote.origin, origin) && same(quote.destination, destination);
}

/**
 * The stored active booking: { id, userId, cancelRequested }. Older versions stored only the id, with
 * no user. cancelRequested: the passenger sent a cancel for it, so a later status 6 is theirs.
 * @param {string | null} raw
 * @returns {{ id: string, userId: number | string | null, cancelRequested: boolean } | null}
 */
export function parseActiveBooking(raw) {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    if (v && typeof v === 'object' && v.id != null) {
      return { id: String(v.id), userId: v.userId ?? null, cancelRequested: v.cancelRequested === true };
    }
  } catch {
    // not JSON: an id saved by an older version
  }
  return { id: String(raw), userId: null, cancelRequested: false };
}

// Euros with two decimals in the locale's style: 12.95 → "12,95 €" in Catalan. Empty for no value.
/** @param {number | string | null | undefined} raw @param {string} [locale] */
export function formatEuros(raw, locale = 'ca') {
  if (raw == null || raw === '' || !Number.isFinite(+raw)) return '';
  return `${(+raw).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

// A price range: "11,70 – 14,60 €". Empty unless both ends are numbers.
/**
 * @param {number | string | null | undefined} min
 * @param {number | string | null | undefined} max
 * @param {string} [locale]
 */
export function formatEuroRange(min, max, locale = 'ca') {
  const from = formatEuros(min, locale);
  const to = formatEuros(max, locale);
  return from && to ? `${from.replace(' €', '')} – ${to}` : '';
}

// The API's "hh:mm:ss" durations, rounded to whole minutes: "00:18:49" → "19 min", "01:05:00" → "1 h 5 min".
// Empty when the text isn't one. Two-part values are left out: idleMinuts "03:19" is mm:ss.
/** @param {string | null | undefined} hms */
export function formatDuration(hms) {
  const m = String(hms ?? '').match(/^(\d+):(\d{1,2}):(\d{1,2})$/);
  if (!m) return '';
  const minutes = Math.round(+m[1] * 60 + +m[2] + +m[3] / 60);
  const h = Math.floor(minutes / 60);
  return h ? `${h} h ${minutes % 60} min` : `${minutes} min`;
}
