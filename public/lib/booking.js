// Builds the requests for a price estimate and a booking, in the shape the official app sends them.
import { CHANNEL, PAYMENT } from './model.js';

/** @typedef {import('./model.js').Point} Point */
/** @typedef {import('./model.js').Service} Service */
/** @typedef {import('./model.js').RouteInfo} RouteInfo */

/**
 * Query for GET /booking/data-request: an immediate trip, paid in cash. With no destination (the passenger
 * tells the driver), it asks for a trip that ends where it starts: only to learn which services there are.
 * Its prices and route are never shown nor sent with the booking.
 * @param {Point} origin @param {Point | null} destination @param {Date} now
 */
export function buildEstimateQuery(origin, destination, now) {
  const arrival = destination || origin;
  return {
    departureX: origin.x,
    departureY: origin.y,
    arrivalX: arrival.x,
    arrivalY: arrival.y,
    date: now.toISOString(),
    metodePagament: PAYMENT.CASH,
    detallMetodePagament: 0,
    immediat: true,
  };
}

// What a booking with no destination sends in place of the destination, its route and its price:
// the passenger tells the driver where to go. Whether the API accepts this shape has not been checked
// against the real service yet. This is the one place to change it.
export const NO_DESTINATION = Object.freeze({
  arrivalX: null,
  arrivalY: null,
  arrivalAddress: null,
  recorregut: null,
  distance: null,
  time: null,
  price: null,
  priceEstimateMin: null,
  priceEstimateMax: null,
});

/**
 * Body for POST /booking.
 * @param {object} p
 * @param {number | string} p.userId
 * @param {Point} p.origin
 * @param {Point | null} p.destination  null: no destination, see NO_DESTINATION
 * @param {Service} p.service  the option the passenger chose
 * @param {RouteInfo} p.route  the route from the same estimate
 * @param {Date} p.now
 */
export function buildBookingRequest({ userId, origin, destination, service, route, now }) {
  const body = {
    responseVersion: 1,
    requestHash: `${userId}${service.id}${now.getTime()}`,
    userId,
    date: now.toISOString(),
    departureX: origin.x,
    departureY: origin.y,
    departureAddress: origin.address,
    arrivalX: destination?.x,
    arrivalY: destination?.y,
    arrivalAddress: destination?.address,
    inmediate: true,
    type: +service.id,
    comments: '',
    motiu: null,
    paymentMethod: PAYMENT.CASH,
    detallMetodePagament: 0,
    chanel: CHANNEL.ANDROID,
    recorregut: route.wkt,
    distance: route.distance,
    time: route.time,
    key: service.key || null,
    price: service.price,
    priceEstimateMin: service.priceRange?.[0],
    priceEstimateMax: service.priceRange?.[1],
    passatgeNom: null,
    passatgeTelf: null,
    fixat: false,
  };
  return destination ? body : { ...body, ...NO_DESTINATION };
}
