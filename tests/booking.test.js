import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBookingRequest, buildEstimateQuery, NO_DESTINATION } from '../public/lib/booking.js';

const origin = { x: '2.14', y: '41.38', address: 'Estació de Sants' };
const destination = { x: '2.19', y: '41.40', address: 'Plaça de les Glòries' };
const now = new Date('2026-12-02T10:00:00.000Z');

test('buildEstimateQuery: an immediate cash trip between the two points', () => {
  assert.deepEqual(buildEstimateQuery(origin, destination, now), {
    departureX: '2.14',
    departureY: '41.38',
    arrivalX: '2.19',
    arrivalY: '41.40',
    date: '2026-12-02T10:00:00.000Z',
    metodePagament: 0,
    detallMetodePagament: 0,
    immediat: true,
  });
});

test('buildEstimateQuery: with no destination, a trip that ends at the pickup, only to list the services', () => {
  const q = buildEstimateQuery(origin, null, now);
  assert.equal(q.arrivalX, origin.x);
  assert.equal(q.arrivalY, origin.y);
  assert.equal(q.departureX, origin.x);
});

test('buildBookingRequest: the body the official app sends, for the chosen service and route', () => {
  const body = buildBookingRequest({
    userId: 42,
    origin,
    destination,
    service: {
      id: '3',
      key: 'abc',
      title: null,
      people: 4,
      luggage: 2,
      closedPrice: false,
      price: undefined,
      priceRange: [11.65, 14.55],
    },
    route: { wkt: 'LINESTRING(2.14 41.38, 2.19 41.40)', distance: '3.951', time: 600 },
    now,
  });
  assert.deepEqual(body, {
    responseVersion: 1,
    requestHash: `423${now.getTime()}`,
    userId: 42,
    date: '2026-12-02T10:00:00.000Z',
    departureX: '2.14',
    departureY: '41.38',
    departureAddress: 'Estació de Sants',
    arrivalX: '2.19',
    arrivalY: '41.40',
    arrivalAddress: 'Plaça de les Glòries',
    inmediate: true,
    type: 3,
    comments: '',
    motiu: null,
    paymentMethod: 0,
    detallMetodePagament: 0,
    chanel: 0,
    recorregut: 'LINESTRING(2.14 41.38, 2.19 41.40)',
    distance: '3.951',
    time: 600,
    key: 'abc',
    price: undefined,
    priceEstimateMin: 11.65,
    priceEstimateMax: 14.55,
    passatgeNom: null,
    passatgeTelf: null,
    fixat: false,
  });
});

test('buildBookingRequest: a fixed price sends the price and no range', () => {
  const body = buildBookingRequest({
    userId: 42,
    origin,
    destination,
    service: {
      id: 1,
      key: null,
      title: null,
      people: null,
      luggage: null,
      closedPrice: true,
      price: 20,
      priceRange: null,
    },
    route: { wkt: undefined, distance: undefined, time: undefined },
    now,
  });
  assert.equal(body.price, 20);
  assert.equal(body.key, null);
  assert.equal(body.priceEstimateMin, undefined);
  // Fields the API left out are left out of the JSON too.
  assert.equal('recorregut' in JSON.parse(JSON.stringify(body)), false);
});

test('buildBookingRequest: with no destination, no arrival point, route or price is sent', () => {
  const body = buildBookingRequest({
    userId: 42,
    origin,
    destination: null,
    service: {
      id: 1,
      key: 'abc',
      title: null,
      people: 4,
      luggage: 2,
      closedPrice: true,
      price: 20,
      priceRange: [11.65, 14.55],
    },
    route: { wkt: 'LINESTRING(2.14 41.38, 2.19 41.40)', distance: '3.951', time: 600 },
    now,
  });
  for (const [field, value] of Object.entries(NO_DESTINATION)) assert.equal(body[field], value, field);
  assert.deepEqual(
    {
      arrivalX: body.arrivalX,
      arrivalY: body.arrivalY,
      arrivalAddress: body.arrivalAddress,
      recorregut: body.recorregut,
      distance: body.distance,
      time: body.time,
      price: body.price,
      priceEstimateMin: body.priceEstimateMin,
      priceEstimateMax: body.priceEstimateMax,
    },
    {
      arrivalX: null,
      arrivalY: null,
      arrivalAddress: null,
      recorregut: null,
      distance: null,
      time: null,
      price: null,
      priceEstimateMin: null,
      priceEstimateMax: null,
    },
  );
  // The rest is the same booking: the pickup, the service and how it is paid.
  assert.equal(body.departureAddress, 'Estació de Sants');
  assert.equal(body.departureX, '2.14');
  assert.equal(body.type, 1);
  assert.equal(body.key, 'abc');
  assert.equal(body.paymentMethod, 0);
  // The nulls are sent, not left out.
  assert.equal(JSON.parse(JSON.stringify(body)).arrivalAddress, null);
});
