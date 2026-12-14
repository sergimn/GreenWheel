import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countryList, FREQUENT_COUNTRIES } from '../public/lib/countries.js';

test('countryList: every country once, with a calling code and a Catalan name', () => {
  const { frequent, others } = countryList('ca');
  const all = [...frequent, ...others];
  assert.ok(all.length > 240, `only ${all.length} countries`);
  assert.equal(new Set(all.map((c) => c.iso)).size, all.length);
  for (const c of all) {
    assert.match(c.iso, /^[A-Z]{2}$/);
    assert.match(c.prefix, /^[1-9]\d{0,2}$/, `${c.iso} has prefix ${c.prefix}`);
    assert.notEqual(c.name, c.iso, `${c.iso} has no name`);
    assert.equal(c.label, `${c.flag} ${c.name} (+${c.prefix})`);
  }
});

test('countryList: Spain leads the frequent countries', () => {
  const { frequent } = countryList('ca');
  assert.deepEqual(
    frequent.map((c) => c.iso),
    FREQUENT_COUNTRIES,
  );
  assert.deepEqual(frequent[0], {
    iso: 'ES',
    prefix: '34',
    name: 'Espanya',
    flag: '🇪🇸',
    label: '🇪🇸 Espanya (+34)',
  });
});

test('countryList: the rest are in Catalan alphabetical order, accents included', () => {
  const { others } = countryList('ca');
  const names = others.map((c) => c.name);
  assert.deepEqual(
    names,
    [...names].sort((a, b) => a.localeCompare(b, 'ca')),
  );
  // "Àustria" sorts with the As, not after Z
  assert.ok(names.indexOf('Àustria') < names.indexOf('Bèlgica'));
  assert.ok(!others.some((c) => FREQUENT_COUNTRIES.includes(c.iso)));
});

test('countryList: countries sharing a calling code are all there', () => {
  const { others } = countryList('ca');
  const withCode = (/** @type {string} */ p) => others.filter((c) => c.prefix === p).map((c) => c.iso);
  assert.ok(['US', 'CA', 'PR'].every((iso) => withCode('1').includes(iso)));
  assert.deepEqual(withCode('7').sort(), ['KZ', 'RU']);
});

test('countryList: names follow the locale, and an unknown locale still gives a list', () => {
  assert.equal(countryList('en').frequent[0].name, 'Spain');
  assert.ok(countryList('not a locale').others.length > 200);
});
