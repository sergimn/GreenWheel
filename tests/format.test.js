import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CITY_BOX,
  METRO_BOX,
  mergeSearchHits,
  escapeHtml,
  exportableSession,
  formatDistance,
  formatDuration,
  formatEuroRange,
  formatEuros,
  formatPrice,
  hasPlannedRoute,
  isVagueAddress,
  nominatimReverseUrl,
  nominatimSearchUrl,
  parseActiveBooking,
  parseLineString,
  quoteMatches,
  resolveLocale,
  shortAddress,
} from '../public/lib/format.js';

test('resolveLocale: uses the first candidate the app supports', () => {
  assert.equal(resolveLocale(['ca', 'es', 'en'], 'en', 'es'), 'en');
  assert.equal(resolveLocale(['ca', 'es', 'en'], null, 'es'), 'es');
});

test('resolveLocale: falls back to the first supported locale', () => {
  assert.equal(resolveLocale(['ca', 'es', 'en'], 'fr', undefined), 'ca');
});

test('formatDistance: values of 1 km or more use km with two decimals', () => {
  assert.equal(formatDistance('3.951'), '3,95 km');
  assert.equal(formatDistance('6.3'), '6,30 km');
});

test('formatDistance: values under 1 km are shown in metres', () => {
  assert.equal(formatDistance('0.5'), '5 m');
});

test('formatPrice: closed prices show the fixed price', () => {
  assert.equal(formatPrice({ closedPrice: true, price: 12, priceRange: null }), '12 €');
});

test('formatPrice: open prices show the estimate range', () => {
  assert.equal(formatPrice({ closedPrice: false, priceRange: [11.65, 14.55] }), '11.65 – 14.55 €');
});

test('parseLineString: returns Leaflet [lat, lng] pairs from lng lat coordinates', () => {
  assert.deepEqual(parseLineString('LINESTRING(2 41, 3 42)'), [
    [41, 2],
    [42, 3],
  ]);
});

test('parseLineString: empty or missing input gives no points', () => {
  assert.deepEqual(parseLineString(''), []);
  assert.deepEqual(parseLineString(null), []);
});

test('hasPlannedRoute: false when the passenger gave no destination', () => {
  assert.equal(hasPlannedRoute({ destiAddress: 'Destino no facilitado' }), false);
  assert.equal(hasPlannedRoute({ destiAddress: 'Destino no facilitado, N/A' }), false);
  assert.equal(hasPlannedRoute({ destiAddress: 'N/A' }), false);
  // A booking sent with no destination may come back with none at all.
  assert.equal(hasPlannedRoute({ destiAddress: null }), false);
  assert.equal(hasPlannedRoute({ destiAddress: '  ' }), false);
  assert.equal(hasPlannedRoute({}), false);
});

test('hasPlannedRoute: true for a real destination address', () => {
  assert.equal(hasPlannedRoute({ destiAddress: 'Estació de Sants, Barcelona' }), true);
});

test('isVagueAddress: an address that is only the city or country', () => {
  for (const a of ['bcn, España', 'Barcelona', 'Barcelona, Catalunya, Espanya', ' BCN ', '', null]) {
    assert.equal(isVagueAddress(a), true, String(a));
  }
  for (const a of [
    'Plaça de les Glòries, Barcelona',
    'Estació de Sants',
    'Estació de Sants, Plaça dels Països Catalans, Barcelona, Espanya',
  ]) {
    assert.equal(isVagueAddress(a), false, a);
  }
});

test('escapeHtml: escapes the characters that matter in HTML', () => {
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
});

test('shortAddress: missing addresses show a dash', () => {
  assert.equal(shortAddress(null), '—');
});

test('shortAddress: long addresses are cut to 42 characters plus an ellipsis', () => {
  const long = 'a'.repeat(60);
  assert.equal(shortAddress(long), `${'a'.repeat(42)}…`);
});

test('exportableSession: keeps only the sign-in fields', () => {
  const exported = exportableSession({
    access_token: 'a',
    refresh_token: 'r',
    token_type: 'bearer',
    userId: 1,
    user: { email: 'x@example.com' },
  });
  assert.deepEqual(exported, { access_token: 'a', refresh_token: 'r', token_type: 'bearer', userId: 1 });
});

test('nominatimSearchUrl: encodes the query and prefers the Barcelona viewbox', () => {
  const url = new URL(nominatimSearchUrl('sant pau'));
  assert.equal(url.origin + url.pathname, 'https://nominatim.openstreetmap.org/search');
  assert.equal(url.searchParams.get('q'), 'sant pau');
  assert.equal(url.searchParams.get('format'), 'json');
  assert.equal(url.searchParams.get('viewbox'), '1.7,41.8,2.5,41.1');
  assert.equal(url.searchParams.get('bounded'), '0');
});

test('nominatim URLs ask for the address in parts, and a map point for addresses only', () => {
  assert.equal(new URL(nominatimSearchUrl('sant pau')).searchParams.get('addressdetails'), '1');
  const url = new URL(nominatimReverseUrl(41.379, 2.1404));
  assert.equal(url.origin + url.pathname, 'https://nominatim.openstreetmap.org/reverse');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    format: 'json',
    addressdetails: '1',
    layer: 'address',
    lat: '41.379',
    lon: '2.1404',
  });
});

test('nominatimSearchUrl: the city search only returns results inside the city box', () => {
  const url = new URL(nominatimSearchUrl('sant pau', CITY_BOX, true));
  assert.equal(url.searchParams.get('viewbox'), CITY_BOX);
  assert.equal(url.searchParams.get('bounded'), '1');
});

test('mergeSearchHits: keeps the order and drops the same OSM object with another place_id', () => {
  const merged = mergeSearchHits(
    [
      { place_id: 1, osm_type: 'node', osm_id: 10 },
      { place_id: 2, osm_type: 'way', osm_id: 20 },
    ],
    [
      { place_id: 9, osm_type: 'way', osm_id: 20 },
      { place_id: 3, osm_type: 'relation', osm_id: 30 },
    ],
  );
  assert.deepEqual(
    merged.map((h) => h.place_id),
    [1, 2, 3],
  );
});

test('METRO_BOX: contains the city box', () => {
  const [cl, ct, cr, cb] = CITY_BOX.split(',').map(Number);
  const [ml, mt, mr, mb] = METRO_BOX.split(',').map(Number);
  assert.ok(ml <= cl && mt >= ct && mr >= cr && mb <= cb);
});

test('quoteMatches: only for the points the quote was asked for', () => {
  const o = { x: '2.1', y: '41.3', address: 'A' };
  const d = { x: '2.2', y: '41.4', address: 'B' };
  const quote = { origin: { ...o }, destination: { ...d } };
  assert.equal(quoteMatches(quote, o, d), true);
  assert.equal(quoteMatches(quote, { ...o, address: 'other text' }, d), true);
  assert.equal(quoteMatches(quote, { ...o, x: '2.15' }, d), false);
  assert.equal(quoteMatches(quote, o, { ...d, y: '41.45' }), false);
  assert.equal(quoteMatches(null, o, d), false);
  assert.equal(quoteMatches(quote, null, d), false);
  // A quote with no destination holds only while the trip has none.
  assert.equal(quoteMatches(quote, o, null), false);
  const pickupOnly = { origin: { ...o }, destination: null };
  assert.equal(quoteMatches(pickupOnly, o, null), true);
  assert.equal(quoteMatches(pickupOnly, o, d), false);
  assert.equal(quoteMatches(pickupOnly, { ...o, x: '2.15' }, null), false);
});

test('parseActiveBooking: reads the new format and ids from older versions', () => {
  assert.equal(parseActiveBooking(null), null);
  assert.equal(parseActiveBooking(''), null);
  assert.deepEqual(parseActiveBooking('{"id":"99","userId":7}'), { id: '99', userId: 7, cancelRequested: false });
  assert.deepEqual(parseActiveBooking('{"id":99}'), { id: '99', userId: null, cancelRequested: false });
  assert.deepEqual(parseActiveBooking('12345'), { id: '12345', userId: null, cancelRequested: false });
  assert.deepEqual(parseActiveBooking('abc'), { id: 'abc', userId: null, cancelRequested: false });
  assert.equal(parseActiveBooking('{"id":"99","userId":7,"cancelRequested":true}')?.cancelRequested, true);
});

test('formatEuros: two decimals in the locale style, empty for no value', () => {
  assert.equal(formatEuros(12.95, 'ca'), '12,95 €');
  assert.equal(formatEuros('12.4', 'ca'), '12,40 €');
  assert.equal(formatEuros(0, 'ca'), '0,00 €');
  assert.equal(formatEuros(null), '');
  assert.equal(formatEuros('abc'), '');
});

test('formatDuration: hh:mm:ss rounded to minutes', () => {
  assert.equal(formatDuration('00:18:49'), '19 min');
  assert.equal(formatDuration('00:17:11'), '17 min');
  assert.equal(formatDuration('01:05:00'), '1 h 5 min');
  assert.equal(formatDuration('03:19'), ''); // two parts are ambiguous
  assert.equal(formatDuration(null), '');
  assert.equal(formatDuration('soon'), '');
});

test('formatEuroRange: both ends in the locale style, empty if either is missing', () => {
  assert.equal(formatEuroRange(11.7, '14.6', 'ca'), '11,70 – 14,60 €');
  assert.equal(formatEuroRange(null, 14.6, 'ca'), '');
  assert.equal(formatEuroRange(11.7, undefined, 'ca'), '');
});
