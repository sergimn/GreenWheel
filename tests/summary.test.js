import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FALLBACK_LOCALE, paymentLabel, setLocale, t } from '../public/lib/i18n.js';
import { normalizeBooking, PAYMENT } from '../public/lib/model.js';
import { tripSummary } from '../public/lib/summary.js';

afterEach(() => setLocale(FALLBACK_LOCALE));

const finished = () =>
  normalizeBooking(JSON.parse(readFileSync(new URL('./fixtures/finished-booking.json', import.meta.url), 'utf8')));

test('tripSummary: price, estimate, cash, distance and time from the door', () => {
  assert.deepEqual(tripSummary(finished(), 'ca', t, paymentLabel), {
    id: 1001,
    price: 'Preu final 12,95 €',
    estimate: "dins l'estimació 11,70 – 14,60 €",
    payment: 'En efectiu al taxista',
    distance: '4,10 km',
    duration: '19 min des que el taxi va arribar',
  });
});

test('tripSummary: says when the price was above or below the estimate', () => {
  const above = { ...finished(), finalPrice: 15.2 };
  assert.equal(tripSummary(above, 'ca', t, paymentLabel).estimate, "per sobre de l'estimació 11,70 – 14,60 €");
  const below = { ...finished(), finalPrice: '9.5' };
  assert.equal(tripSummary(below, 'ca', t, paymentLabel).estimate, "per sota de l'estimació 11,70 – 14,60 €");
});

test('tripSummary: lines the API gave nothing for are empty', () => {
  const bare = { ...finished(), finalPrice: null, estimatedPrice: null, realDistance: null, realDuration: null };
  const s = tripSummary(bare, 'ca', t, paymentLabel);
  assert.equal(s.price, '');
  assert.equal(s.estimate, '');
  assert.equal(s.distance, '');
  assert.equal(s.duration, '');
});

test('tripSummary: other payment methods use their label', () => {
  const card = { ...finished(), paymentMethod: PAYMENT.CARD };
  assert.equal(tripSummary(card, 'ca', t, paymentLabel).payment, 'Targeta');
});

test('tripSummary: no estimate line for a trip booked with no destination, by phone or in the app', () => {
  const raw = JSON.parse(readFileSync(new URL('./fixtures/finished-booking.json', import.meta.url), 'utf8'));
  // By phone the API prices it to the city centre; from this app it may come back with no destination at all.
  for (const destiAddress of ['Destino no facilitado', 'bcn, España', null]) {
    const s = tripSummary(normalizeBooking({ ...raw, destiAddress }), 'ca', t, paymentLabel);
    assert.equal(s.estimate, '', String(destiAddress));
    assert.equal(s.price, 'Preu final 12,95 €');
    assert.equal(s.distance, '4,10 km');
  }
});
