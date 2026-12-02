// Pure helpers used by the UI. No DOM access here, so they can be unit tested.

// Same rule as the official app's DistanceFormatter: values >= 1 are km, otherwise metres.
export function formatDistance(raw, locale = 'ca') {
  const n = +raw;
  if (n >= 1) return `${n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} km`;
  return `${+String(raw).split('.')[1]} m`;
}

export function formatPrice(s) {
  if (s.closedPrice) return `${s.price} €`;
  const [a, b] = s.priceStimate || [];
  return `${a} – ${b} €`;
}

export function formatDate(iso, locale = 'ca') {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' });
}

// First candidate the app supports, otherwise the first supported locale.
export function resolveLocale(supported, ...candidates) {
  return candidates.find((c) => supported.includes(c)) ?? supported[0];
}

// Boxes are left,top,right,bottom in lng,lat. The city box is searched first, then the metro area.
export const CITY_BOX = '2.05,41.48,2.23,41.31';
export const METRO_BOX = '1.7,41.8,2.5,41.1';

// bounded: only results inside the box. Otherwise results inside the box are listed first.
export function nominatimSearchUrl(q, viewbox = METRO_BOX, bounded = false) {
  const params = new URLSearchParams({ format: 'json', limit: '5', viewbox, bounded: bounded ? '1' : '0', q });
  return `https://nominatim.openstreetmap.org/search?${params}`;
}

// Joins result lists in order, keeping the first copy of each OSM object. place_id is not stable
// across queries, so the same object can come back with a different place_id.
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

export function shortAddress(a) {
  if (!a) return '—';
  return a.length > 45 ? `${a.slice(0, 42)}…` : a;
}

// The API says "Destino no facilitado" when the passenger gave no destination.
export function hasPlannedRoute(b) {
  return String(b.destiAddress || '').trim() !== 'Destino no facilitado';
}

// Parses a LINESTRING(lng lat, ...) into Leaflet [lat, lng] pairs.
export function parseLineString(wkt) {
  const nums = [...String(wkt || '').matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => +m[0]);
  const pts = [];
  for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i + 1], nums[i]]);
  return pts;
}

export function escapeHtml(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}

// Only the fields needed to sign in again. No personal data.
export function exportableSession(s) {
  return { access_token: s.access_token, refresh_token: s.refresh_token, token_type: s.token_type, userId: s.userId };
}

// A price quote is only valid for the exact points it was asked for. Points are { x, y } strings.
export function quoteMatches(quote, origin, destination) {
  if (!quote || !origin || !destination) return false;
  const same = (a, b) => a.x === b.x && a.y === b.y;
  return same(quote.origin, origin) && same(quote.destination, destination);
}

// The stored active booking: { id, userId }. Older versions stored only the id, with no user.
export function parseActiveBooking(raw) {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    if (v && typeof v === 'object' && v.id != null) return { id: String(v.id), userId: v.userId ?? null };
  } catch {
    // not JSON: an id saved by an older version
  }
  return { id: String(raw), userId: null };
}
