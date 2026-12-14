import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  callingCodes,
  countryList,
  FREQUENT_COUNTRIES,
  METADATA_INTEGRITY,
  METADATA_URL,
} from '../public/lib/countries.js';

// The same file the login fetches from unpkg, from the devDependency.
const PACKAGE = new URL('../node_modules/libphonenumber-js/', import.meta.url);
const FILE = readFileSync(new URL('metadata.min.json', PACKAGE));
const CODES = callingCodes(JSON.parse(FILE.toString()));

test('the URL, the SRI hash and the devDependency pin the same libphonenumber-js', () => {
  const { version } = JSON.parse(readFileSync(new URL('package.json', PACKAGE), 'utf8'));
  assert.equal(METADATA_URL, `https://unpkg.com/libphonenumber-js@${version}/metadata.min.json`);
  assert.equal(METADATA_INTEGRITY, `sha384-${createHash('sha384').update(FILE).digest('base64')}`);
});

test('callingCodes: every country in the metadata, with its code', () => {
  assert.ok(Object.keys(CODES).length > 240, `only ${Object.keys(CODES).length} countries`);
  for (const [iso, prefix] of Object.entries(CODES)) {
    assert.match(iso, /^[A-Z]{2}$/);
    assert.match(prefix, /^[1-9]\d{0,2}$/, `${iso} has prefix ${prefix}`);
  }
  assert.equal(CODES.DE, '49');
  assert.equal(CODES.US, '1');
  assert.equal(CODES.CA, '1');
  assert.equal(CODES.KZ, '7');
});

test('callingCodes: the frequent countries written by hand agree with the metadata', () => {
  for (const [iso, prefix] of Object.entries(FREQUENT_COUNTRIES)) assert.equal(CODES[iso], prefix, iso);
});

test('callingCodes: anything that is not the metadata is refused', () => {
  for (const bad of [null, {}, [], 'text', { country_calling_codes: {} }, { country_calling_codes: { x: ['ES'] } }]) {
    assert.throws(() => callingCodes(bad), /no calling codes/);
  }
});

test('countryList: before the codes load, only the frequent countries, Spain first', () => {
  const { frequent, others } = countryList('ca');
  assert.deepEqual(others, []);
  assert.deepEqual(
    frequent.map((c) => c.label),
    ['🇪🇸 Espanya (+34)', '🇦🇩 Andorra (+376)', '🇫🇷 França (+33)', '🇵🇹 Portugal (+351)'],
  );
  assert.deepEqual(frequent[0], { iso: 'ES', prefix: '34', name: 'Espanya', flag: '🇪🇸', label: '🇪🇸 Espanya (+34)' });
});

test('countryList: once loaded, every country once, with a flag and a Catalan name', () => {
  const { frequent, others } = countryList('ca', CODES);
  const all = [...frequent, ...others];
  assert.equal(all.length, Object.keys(CODES).length);
  assert.equal(new Set(all.map((c) => c.iso)).size, all.length);
  for (const c of all) {
    assert.notEqual(c.name, c.iso, `${c.iso} has no name`);
    assert.equal(c.label, `${c.flag} ${c.name} (+${c.prefix})`);
  }
});

test('countryList: the rest are in Catalan alphabetical order, accents included', () => {
  const { others } = countryList('ca', CODES);
  const names = others.map((c) => c.name);
  assert.deepEqual(
    names,
    [...names].sort((a, b) => a.localeCompare(b, 'ca')),
  );
  // "Àustria" sorts with the As, not after Z
  assert.ok(names.indexOf('Àustria') < names.indexOf('Bèlgica'));
  assert.ok(!others.some((c) => c.iso in FREQUENT_COUNTRIES));
});

test('countryList: names follow the locale, and an unknown locale still gives a list', () => {
  assert.equal(countryList('en').frequent[0].name, 'Spain');
  assert.equal(countryList('not a locale', CODES).others.length, Object.keys(CODES).length - 4);
});

test('index.html: the countries written there are the frequent ones, as countryList labels them in Catalan', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const select = html.match(/<select name="prefix"[^>]*>([\s\S]*?)<\/select>/)?.[1] ?? '';
  const written = [...select.matchAll(/<option value="(\d+)" data-iso="([A-Z]{2})"( selected)?>([^<]*)<\/option>/g)];
  assert.deepEqual(
    written.map(([, prefix, iso, , label]) => ({ prefix, iso, label })),
    countryList('ca').frequent.map(({ prefix, iso, label }) => ({ prefix, iso, label })),
  );
  assert.deepEqual(
    written.map(([, , , selected]) => Boolean(selected)),
    [true, false, false, false],
  );
});
