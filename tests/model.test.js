import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FINAL_STATUSES,
  STATUS,
  greetingName,
  isFinalStatus,
  isTaxiAssigned,
  normalizeActiveBookings,
  normalizeBooking,
  normalizeEstimate,
  normalizeHistory,
  pickText,
  statusTone,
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
  dataCreacio: '2026-11-30T09:59:58Z',
  tipusServeiI18n: { ca: 'Taxi', es: 'Taxi' },
  origenAddress: 'Sants',
  origenX: '2.1404',
  origenY: '41.3790',
  destiAddress: 'Glòries',
  destiX: '2.1870',
  destiY: '41.4036',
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
  dataAssignacio: '2026-11-30T10:02:00Z',
};

test('normalizeBooking: renames the API fields', () => {
  assert.deepEqual(normalizeBooking(rawBooking), {
    id: 7,
    status: 5,
    date: '2026-11-30T10:00:00Z',
    createdAt: '2026-11-30T09:59:58Z',
    serviceName: { ca: 'Taxi', es: 'Taxi' },
    originAddress: 'Sants',
    pickup: [41.379, 2.1404],
    destinationAddress: 'Glòries',
    hasDestination: true,
    dropoff: [41.4036, 2.187],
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
    paymentMethod: 0,
    assignedAt: '2026-11-30T10:02:00Z',
    finishedAt: null,
    cancelledAt: null,
    operatorNote: null,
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
  assert.equal(b.destinationAddress, null);
  assert.equal(b.plannedRoute, null);
  assert.equal(b.dropoff, null);
});

test('normalizeBooking: a booking sent with no destination may come back with no address at all', () => {
  for (const destiAddress of [null, '', ' ']) {
    const b = normalizeBooking({ ...rawBooking, destiAddress, destiX: '0', destiY: '0' });
    assert.equal(b.hasDestination, false, String(destiAddress));
    assert.equal(b.dropoff, null);
    assert.equal(b.plannedRoute, null);
  }
});

test('normalizeBooking: a destination that is only the city is no destination', () => {
  // A phone operator can type "bcn, España" when the passenger gave none: the API puts it at the city centre.
  const b = normalizeBooking({ ...rawBooking, destiAddress: 'bcn, España', destiX: '2.1686', destiY: '41.3874' });
  assert.equal(b.hasDestination, false);
  assert.equal(b.destinationAddress, null);
  assert.equal(b.dropoff, null);
  assert.equal(b.plannedRoute, null);
});

test('normalizeBooking: no estimate when the passenger gave no destination', () => {
  // A phone booking with no destination is priced to the city centre: a point nobody gave.
  for (const destiAddress of ['Destino no facilitado', 'Destino no facilitado, N/A', 'bcn, España', null]) {
    const b = normalizeBooking({ ...rawBooking, destiAddress, destiX: '2.1686', destiY: '41.3874' });
    assert.equal(b.estimatedPrice, null, String(destiAddress));
    assert.equal(b.estimatedDistance, null, String(destiAddress));
    assert.equal(b.estimatedDuration, null, String(destiAddress));
  }
  // The final price stays: that is what the taximeter charged.
  assert.equal(normalizeBooking({ ...rawBooking, destiAddress: 'bcn, España' }).finalPrice, '11.20');
});

test('normalizeBooking: 0,0 coordinates are no point', () => {
  assert.equal(normalizeBooking({ origenX: '0', origenY: '0' }).pickup, null);
  assert.equal(normalizeBooking({ destiAddress: 'Glòries', destiX: '0', destiY: '0' }).dropoff, null);
  // Only both at zero: the prime meridian and the equator are real places.
  assert.deepEqual(normalizeBooking({ origenX: '0', origenY: '41.4' }).pickup, [41.4, 0]);
});

test('normalizeBooking: the dropoff is [lat, lng] like the pickup, and null without a destination', () => {
  assert.deepEqual(
    normalizeBooking({ destiAddress: 'Glòries', destiX: '2.1870', destiY: '41.4036' }).dropoff,
    [41.4036, 2.187],
  );
  assert.equal(normalizeBooking({ destiAddress: 'Glòries' }).dropoff, null);
  assert.equal(
    normalizeBooking({ destiAddress: 'Destino no facilitado', destiX: '2.1870', destiY: '41.4036' }).dropoff,
    null,
  );
});

test('normalizeBooking: the operator note is trimmed, and empty notes are none', () => {
  // Invented text, in the shape a phone operator writes it.
  assert.equal(
    normalizeBooking({ observacions: 'AVISAT DE RETARD DE 15 MINUTS ' }).operatorNote,
    'AVISAT DE RETARD DE 15 MINUTS',
  );
  assert.equal(normalizeBooking({ observacions: '  ' }).operatorNote, null);
  assert.equal(normalizeBooking({ observacions: null }).operatorNote, null);
});

test('isTaxiAssigned: from "on the way" until the trip ends', () => {
  assert.equal(isTaxiAssigned({ status: STATUS.INTEGRATED, assignedAt: null }), false);
  assert.equal(isTaxiAssigned({ status: STATUS.SEARCHING, assignedAt: null }), false);
  assert.equal(isTaxiAssigned({ status: STATUS.INTEGRATED, assignedAt: '2026-11-30T10:02:00Z' }), true);
  for (const status of [STATUS.ON_THE_WAY, STATUS.AT_THE_DOOR, STATUS.ON_BOARD]) {
    assert.equal(isTaxiAssigned({ status, assignedAt: null }), true);
  }
  assert.equal(isTaxiAssigned({ status: STATUS.FINISHED, assignedAt: '2026-11-30T10:02:00Z' }), false);
  assert.equal(isTaxiAssigned({ status: null, assignedAt: null }), false);
});

test('normalizeActiveBookings: reads the plain list the API sends, without ended bookings', () => {
  // The shape of GET /booking/user/{id}/active, with invented values.
  const raw = [
    {
      id: 11,
      estat: 1.0,
      dataServei: '2026-11-30T10:00:00.000Z',
      origenAddress: 'Sagrada Família, Barcelona',
      destiAddress: 'Destino no facilitado',
      metodePagament: 0,
      tipusServei: 0,
      tipusServeiI18n: { ca: 'Servei estàndard' },
      inmediat: true,
    },
    { id: 12, estat: 2.0, origenAddress: 'Sants', destiAddress: 'Glòries' },
    { id: 13, estat: 6.0 },
    { estat: 1 },
  ];
  const list = normalizeActiveBookings(raw);
  assert.deepEqual(
    list.map((b) => [b.id, b.status, b.hasDestination]),
    [
      [11, 1, false],
      [12, 2, true],
    ],
  );
  assert.deepEqual(normalizeActiveBookings([]), []);
  assert.deepEqual(normalizeActiveBookings(null), []);
  assert.deepEqual(
    normalizeActiveBookings({ booking: [{ id: 5, estat: 1 }] }).map((b) => b.id),
    [5],
  );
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

test('statusTone: finished is done, both cancels are cancelled, other known codes are ongoing', () => {
  assert.equal(statusTone(STATUS.FINISHED), 'done');
  assert.equal(statusTone(STATUS.CANCELLED), 'cancelled');
  assert.equal(statusTone(STATUS.PAYMENT_CANCELLED), 'cancelled');
  for (const code of Object.values(STATUS).filter((c) => !FINAL_STATUSES.includes(c))) {
    assert.equal(statusTone(code), 'ongoing');
  }
  assert.equal(statusTone('5'), null);
  assert.equal(statusTone(null), null);
  assert.equal(statusTone(42), null);
});

test('greetingName: the first word of the profile name, or null with none', () => {
  assert.equal(greetingName({ nom: 'Anna' }), 'Anna');
  assert.equal(greetingName({ nom: '  Anna  Puig ', cognoms: null }), 'Anna');
  assert.equal(greetingName({ nom: 'Anna Puig', cognoms: '  ' }), 'Anna');
  assert.equal(greetingName({ nom: ' Maria  Dolors ', cognoms: 'Puig Serra' }), 'Maria Dolors');
  for (const user of [null, undefined, {}, { nom: null }, { nom: '   ' }, { nom: 7 }]) {
    assert.equal(greetingName(user), null);
  }
});
