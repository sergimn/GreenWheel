import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FINAL_STATUSES,
  STATUS,
  isFinalStatus,
  normalizeBooking,
  normalizeEstimate,
  normalizeHistory,
  pickText,
} from '../public/lib/model.js';

test('isFinalStatus: finished, cancelled and payment cancelled stop tracking', () => {
  assert.deepEqual([...FINAL_STATUSES], [5, 6, 55]);
  for (const code of [STATUS.FINISHED, STATUS.CANCELLED, STATUS.PAYMENT_CANCELLED])
    assert.equal(isFinalStatus(code), true);
  for (const code of [STATUS.SEARCHING, STATUS.ON_THE_WAY, STATUS.ON_BOARD, null, undefined, '5']) {
    assert.equal(isFinalStatus(code), false);
  }
});

test('normalizeEstimate: keeps only the taxi group and renames the API fields', () => {
  const estimate = normalizeEstimate({
    groupService: [
      { profileId: 3, services: [{ id: 99 }] },
      {
        profileId: 0,
        services: [
          {
            id: 1,
            key: 'k1',
            title: { ca: 'Taxi' },
            people: 4,
            bagagge: 2,
            closedPrice: false,
            priceStimate: [11.65, 14.55],
          },
          { id: 2, title: null, closedPrice: true, price: 20 },
        ],
      },
    ],
    info: { wkt: 'LINESTRING(2 41, 3 42)', distance: '3.951', time: 600 },
  });
  assert.deepEqual(estimate.services, [
    {
      id: 1,
      key: 'k1',
      title: { ca: 'Taxi' },
      people: 4,
      luggage: 2,
      closedPrice: false,
      price: undefined,
      priceRange: [11.65, 14.55],
    },
    { id: 2, key: null, title: null, people: null, luggage: null, closedPrice: true, price: 20, priceRange: null },
  ]);
  assert.deepEqual(estimate.route, { wkt: 'LINESTRING(2 41, 3 42)', distance: '3.951', time: 600 });
});

test('normalizeEstimate: an empty response gives no services and no route', () => {
  const estimate = normalizeEstimate(null);
  assert.deepEqual(estimate.services, []);
  assert.deepEqual(estimate.route, { wkt: undefined, distance: undefined, time: undefined });
});

const rawBooking = {
  id: 7,
  estat: 5,
  dataServei: '2026-11-30T10:00:00Z',
  tipusServeiI18n: { ca: 'Taxi', es: 'Taxi' },
  origenAddress: 'Sants',
  origenX: '2.1404',
  origenY: '41.3790',
  destiAddress: 'Glòries',
  recorregutEstimat: 'LINESTRING(2 41, 3 42)',
  tracking: 'LINESTRING(2 41, 2.5 41.5)',
  importEstimatMin: 10,
  importEstimatMax: 12,
  import: '11.20',
  distanciaEstimada: '4.1',
  duradaEstimada: '12 min',
  realDistance: '0',
  realDuration: '',
  marca: 'Toyota',
  matricula: '1234ABC',
  metodePagament: 0,
  dataCreacio: '2026-11-30T09:59:30Z',
  dataAssignacio: '2026-11-30T10:02:00Z',
};

test('normalizeBooking: renames the API fields', () => {
  assert.deepEqual(normalizeBooking(rawBooking), {
    id: 7,
    status: 5,
    date: '2026-11-30T10:00:00Z',
    serviceName: { ca: 'Taxi', es: 'Taxi' },
    originAddress: 'Sants',
    pickup: [41.379, 2.1404],
    destinationAddress: 'Glòries',
    hasDestination: true,
    plannedRoute: 'LINESTRING(2 41, 3 42)',
    tracking: 'LINESTRING(2 41, 2.5 41.5)',
    estimatedPrice: { min: 10, max: 12 },
    finalPrice: '11.20',
    amountCharged: 11.2,
    estimatedDistance: '4.1',
    estimatedDuration: '12 min',
    realDistance: null,
    realDuration: null,
    vehicle: 'Toyota · 1234ABC',
    vehicleMake: 'Toyota',
    plate: '1234ABC',
    createdAt: '2026-11-30T09:59:30Z',
    paymentMethod: 0,
    assignedAt: '2026-11-30T10:02:00Z',
    finishedAt: null,
    cancelledAt: null,
  });
});

test('normalizeBooking: status is read from "status" first, then "estat"', () => {
  assert.equal(normalizeBooking({ status: 2 }).status, 2);
  assert.equal(normalizeBooking({ estat: 3 }).status, 3);
  assert.equal(normalizeBooking({ status: 0, estat: 3 }).status, 0);
  assert.equal(normalizeBooking({}).status, null);
});

test('normalizeBooking: status codes are numbers, numeric strings included', () => {
  assert.equal(normalizeBooking({ estat: 5.0 }).status, 5);
  assert.equal(normalizeBooking({ estat: '5' }).status, 5);
  assert.equal(normalizeBooking({ estat: '1.0' }).status, 1);
  assert.equal(normalizeBooking({ estat: '0.5' }).status, 0.5);
  for (const bad of ['', ' ', 'x', true, NaN, {}]) assert.equal(normalizeBooking({ estat: bad }).status, null);
  // So a string "5" also stops tracking.
  assert.equal(isFinalStatus(normalizeBooking({ estat: '5' }).status), true);
});

test('normalizeBooking: the pickup is [lat, lng] from the x/y strings, or null', () => {
  assert.deepEqual(normalizeBooking({ origenX: '2.1404', origenY: '41.3790' }).pickup, [41.379, 2.1404]);
  assert.equal(normalizeBooking({}).pickup, null);
  assert.equal(normalizeBooking({ origenX: '', origenY: '41.3790' }).pickup, null);
  assert.equal(normalizeBooking({ origenX: 'x', origenY: '41.3790' }).pickup, null);
});

test('normalizeBooking: no planned route when the passenger gave no destination', () => {
  const b = normalizeBooking({ ...rawBooking, destiAddress: 'Destino no facilitado' });
  assert.equal(b.hasDestination, false);
  assert.equal(b.plannedRoute, null);
});

test('normalizeBooking: the creation time', () => {
  assert.equal(normalizeBooking({ dataCreacio: '2026-11-30T09:58:00Z' }).createdAt, '2026-11-30T09:58:00Z');
  assert.equal(normalizeBooking({}).createdAt, null);
});
test('normalizeBooking: a zero final price is no final price', () => {
  assert.equal(normalizeBooking({ import: 0 }).finalPrice, null);
  assert.equal(normalizeBooking({ import: '0.00' }).finalPrice, null);
});

test('normalizeBooking: amountCharged keeps a zero, and is null when the API sends none', () => {
  assert.equal(normalizeBooking({ import: 0 }).amountCharged, 0);
  assert.equal(normalizeBooking({ import: '12.95' }).amountCharged, 12.95);
  assert.equal(normalizeBooking({}).amountCharged, null);
  assert.equal(normalizeBooking({ import: null }).amountCharged, null);
});

test('normalizeHistory: reads the booking list, and nothing from an empty response', () => {
  assert.deepEqual(
    normalizeHistory({ booking: [rawBooking] }).map((b) => b.id),
    [7],
  );
  assert.deepEqual(normalizeHistory(null), []);
});

test('pickText: the locale, then Spanish, then English, then empty', () => {
  assert.equal(pickText({ ca: 'Cotxe', es: 'Coche', en: 'Car' }, 'ca'), 'Cotxe');
  assert.equal(pickText({ es: 'Coche', en: 'Car' }, 'ca'), 'Coche');
  assert.equal(pickText({ en: 'Car' }, 'ca'), 'Car');
  assert.equal(pickText(null, 'ca'), '');
});
