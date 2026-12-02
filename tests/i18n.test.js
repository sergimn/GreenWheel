import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ageText, FALLBACK_LOCALE, paymentLabel, setLocale, statusLabel, t } from '../public/lib/i18n.js';
import { STATUS } from '../public/lib/model.js';
import { MESSAGES } from '../public/lib/strings.js';

afterEach(() => setLocale(FALLBACK_LOCALE));

test('t: fills the placeholders', () => {
  assert.equal(t('booking.created', { id: 12 }), 'Reserva creada (12).');
});

test('t: a locale without its own texts falls back to Catalan', () => {
  setLocale('en');
  assert.equal(t('trip.estimate'), 'Veure preus');
});

test('t: a locale text wins over the Catalan one', () => {
  MESSAGES.xx = { 'trip.estimate': 'See prices' };
  try {
    setLocale('xx');
    assert.equal(t('trip.estimate'), 'See prices');
    assert.equal(t('trip.book'), 'Reserva');
  } finally {
    delete MESSAGES.xx;
  }
});

test('t: an unknown key shows the key, so it is easy to spot', () => {
  assert.equal(t('nope.missing'), 'nope.missing');
});

test('statusLabel: every STATUS code has a text, unknown codes show the code', () => {
  for (const code of Object.values(STATUS)) assert.notEqual(statusLabel(code), `Estat ${code}`);
  assert.equal(statusLabel(STATUS.AT_THE_DOOR), 'Taxi a la porta');
  assert.equal(statusLabel(STATUS.PAYMENT_PENDING), 'Pagament pendent');
  assert.equal(statusLabel(7), 'Estat 7');
  assert.equal(statusLabel(null), 'Estat ?');
});

test('paymentLabel: known methods have a text, unknown ones are empty', () => {
  assert.equal(paymentLabel(0), 'Efectiu');
  assert.equal(paymentLabel(9), '');
  assert.equal(paymentLabel(null), '');
});

// index.html keeps the Catalan texts too, so the page reads right before app.js runs. They must match
// strings.js, or the page would change when the texts are applied.
test('index.html: every marked text exists in strings.js and matches the Catalan text', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const squash = (s) => s.replace(/\s+/g, ' ').trim();
  const decode = (s) =>
    s
      .replace(/&amp;/g, '&')
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"');
  let checked = 0;
  for (const m of html.matchAll(/<(\w+)[^>]*\sdata-i18n="([^"]+)"[^>]*>([^<]*)<\/\1\s*>/g)) {
    const [, , key, text] = m;
    assert.ok(key in MESSAGES.ca, `${key} is missing from strings.js`);
    assert.equal(squash(decode(text)), MESSAGES.ca[key], `index.html text for ${key}`);
    checked++;
  }
  // data-i18n replaces the element's whole text, so it must only mark elements that hold plain text.
  assert.equal(checked, html.split(' data-i18n="').length - 1, 'a data-i18n element has child elements');
  for (const m of html.matchAll(/\s([\w-]+)="([^"]*)"\s+data-i18n-\1="([^"]+)"/g)) {
    const [, , value, key] = m;
    assert.equal(decode(value), MESSAGES.ca[key], `index.html attribute for ${key}`);
    checked++;
  }
  assert.ok(checked > 30, `only ${checked} texts were checked`);
});

test('ageText: seconds under a minute, then whole minutes', () => {
  assert.equal(ageText(12_400), '12 s');
  assert.equal(ageText(59_400), '59 s');
  assert.equal(ageText(60_000), '1 min');
  assert.equal(ageText(150_000), '2 min');
  assert.equal(ageText(-500), '0 s');
});
