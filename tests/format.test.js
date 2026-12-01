import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeHtml,
  exportableSession,
  formatDistance,
  formatPrice,
  hasPlannedRoute,
  nominatimSearchUrl,
  parseLineString,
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
  assert.equal(formatPrice({ closedPrice: true, price: 12 }), '12 €');
});

test('formatPrice: open prices show the estimate range', () => {
  assert.equal(formatPrice({ closedPrice: false, priceStimate: [11.65, 14.55] }), '11.65 – 14.55 €');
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
});

test('hasPlannedRoute: true for a real destination address', () => {
  assert.equal(hasPlannedRoute({ destiAddress: 'Estació de Sants, Barcelona' }), true);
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
