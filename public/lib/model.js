// The taxi API's responses, turned into objects with clear names. The API mixes Catalan, Spanish and
// a few typos (priceStimate, bagagge); only this file knows its field names, the UI reads the
// normalized shapes below.
import { hasPlannedRoute, isVagueAddress } from './format.js';

/** Booking status codes, as the official app names them. */
export const STATUS = Object.freeze({
  PENDING: 0,
  PAYMENT_PENDING: 0.5,
  INTEGRATED: 1,
  ACCEPTED: 1.25,
  SEARCHING: 1.5,
  AWAITING_IMPORT: 1.75,
  ON_THE_WAY: 2,
  AT_THE_DOOR: 3,
  ON_BOARD: 4,
  FINISHED: 5,
  CANCELLED: 6,
  PAYMENT_CANCELLED: 55,
});

/** Statuses after which a booking never changes again, so tracking stops. */
export const FINAL_STATUSES = Object.freeze([STATUS.FINISHED, STATUS.CANCELLED, STATUS.PAYMENT_CANCELLED]);

/** @param {unknown} code */
export function isFinalStatus(code) {
  return FINAL_STATUSES.includes(/** @type {any} */ (code));
}

/**
 * How a status reads at a glance in the history: done (finished), cancelled (by anyone, or an
 * abandoned payment) or ongoing (any other known status). Null for a missing or unknown code.
 * @param {unknown} code @returns {'done' | 'cancelled' | 'ongoing' | null}
 */
export function statusTone(code) {
  if (code === STATUS.FINISHED) return 'done';
  if (code === STATUS.CANCELLED || code === STATUS.PAYMENT_CANCELLED) return 'cancelled';
  return Object.values(STATUS).includes(/** @type {any} */ (code)) ? 'ongoing' : null;
}

/** Payment method codes. Bookings from this app are always cash. */
export const PAYMENT = Object.freeze({ CASH: 0, CARD: 1, COMPANY: 2, CASH_AND_COMPANY: 3, POS: 4 });

/** Sales channel codes. The backend only accepts these integers, not strings. */
export const CHANNEL = Object.freeze({ ANDROID: 0, IOS: 1 });

/** The service group for ordinary taxis in an estimate. */
export const TAXI_PROFILE_ID = 0;

/**
 * @typedef {{ x: string, y: string, address: string, label?: string, addressPending?: boolean }} Point
 *   x = longitude and y = latitude, as strings like the official app sends them. address: the full
 *   name. label: the short address suggested for the driver, when Nominatim's structured address
 *   gave one. addressPending: the street address is still being looked up.
 * @typedef {Record<string, string>} I18nText  texts by locale code, as the API sends them
 *
 * @typedef {object} Service  one option in a price estimate
 * @property {number | string} id
 * @property {string | null} key
 * @property {I18nText | null} title
 * @property {number | string | null} people
 * @property {number | string | null} luggage
 * @property {boolean} closedPrice  true: price is fixed; false: priceRange is an estimate
 * @property {number | string | undefined} price
 * @property {[number, number] | null} priceRange
 *
 * @typedef {object} RouteInfo  the planned route an estimate was made for
 * @property {string | undefined} wkt  LINESTRING(lng lat, ...)
 * @property {number | string | undefined} distance
 * @property {number | string | undefined} time
 *
 * @typedef {{ services: Service[], route: RouteInfo }} Estimate
 *
 * @typedef {object} Booking  a booking, from GET /booking/{id}, the history list or the active list
 * @property {number | string} id
 * @property {number | null} status  see STATUS
 * @property {string | null} date  when the taxi is wanted (now, for an immediate trip)
 * @property {I18nText | null} serviceName
 * @property {string | null} originAddress
 * @property {[number, number] | null} pickup  [lat, lng] of the pickup, or null when the API sends none
 * @property {string | null} destinationAddress  null without a destination: no "Destino no facilitado"
 * @property {boolean} hasDestination  false when the passenger gave none, or only the city, like "bcn, España"
 * @property {[number, number] | null} dropoff  [lat, lng] of the destination, or null when the passenger gave none
 * @property {string | null} plannedRoute  WKT, or null without a destination
 * @property {string | null} tracking  WKT of the real GPS trail
 * @property {{ min: number | string, max: number | string } | null} estimatedPrice  null without a destination
 * @property {number | string | null} finalPrice  null until the trip is paid (the API sends 0 before)
 * @property {number | null} amountCharged  the API's import as a number, 0 included: 0 after a no-taxi cancel
 * @property {number | string | null} estimatedDistance  null without a destination
 * @property {string | null} estimatedDuration  null without a destination
 * @property {number | string | null} realDistance
 * @property {string | null} realDuration
 * @property {string} vehicle  "brand · plate", or empty
 * @property {string | null} vehicleMake  make and model as one text, e.g. "Toyota Corolla Sedan"
 * @property {string | null} plate  as the API sends it, e.g. "1234BCD"
 * @property {string | null} createdAt  when the booking was made
 * @property {number | null} paymentMethod  see PAYMENT
 * @property {string | null} assignedAt
 * @property {string | null} finishedAt
 * @property {string | null} cancelledAt
 * @property {string | null} operatorNote  free text the phone operator wrote when taking the booking, such as
 *   a delay warning. Plain text from the API: never parse it or treat it as an arrival time.
 */

/** @param {any} raw @returns {Service} */
export function normalizeService(raw) {
  return {
    id: raw.id,
    key: raw.key || null,
    title: raw.title || null,
    people: raw.people ?? null,
    luggage: raw.bagagge ?? null,
    closedPrice: Boolean(raw.closedPrice),
    price: raw.price,
    priceRange: Array.isArray(raw.priceStimate) ? [raw.priceStimate[0], raw.priceStimate[1]] : null,
  };
}

/** GET /booking/data-request. @param {any} raw @returns {Estimate} */
export function normalizeEstimate(raw) {
  const taxi = (raw?.groupService || []).find((/** @type {any} */ g) => g.profileId === TAXI_PROFILE_ID);
  const info = raw?.info || {};
  return {
    services: (taxi?.services || []).map(normalizeService),
    // Fields the API leaves out stay undefined, so the booking request leaves them out too.
    route: { wkt: info.wkt, distance: info.distance, time: info.time },
  };
}

/** @param {any} v */
const positive = (v) => (+v > 0 ? v : null);

// Status codes come as numbers (1, 1.0, 0.5); a numeric string is read as its number, anything
// else as no status, so every comparison with STATUS sees the same type.
/** @param {any} v @returns {number | null} */
function statusCode(v) {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

// The API sends coordinates as strings, x = longitude and y = latitude. 0,0 (in the sea off Africa)
// means the point was never set, e.g. a phone booking the operator didn't place on the map.
/** @param {any} x @param {any} y @returns {[number, number] | null} */
function latLng(x, y) {
  if (x == null || y == null || x === '' || y === '') return null;
  const lat = Number(y);
  const lng = Number(x);
  return Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng) ? [lat, lng] : null;
}

/** @param {any} raw @returns {Booking} */
export function normalizeBooking(raw) {
  const b = raw || {};
  // A phone operator can type just the city ("bcn, España") when the passenger gave no destination. The
  // API places and prices it at the city centre, a point nobody gave: the text, the point, the route, the
  // price, distance and duration all mean nothing then, so they are left out.
  const hasDestination = hasPlannedRoute(b) && !isVagueAddress(b.destiAddress);
  const note = typeof b.observacions === 'string' ? b.observacions.trim() : '';
  return {
    id: b.id,
    // The status comes as "status" in some responses and "estat" in others.
    status: statusCode(b.status ?? b.estat),
    date: b.dataServei || null,
    serviceName: b.tipusServeiI18n || null,
    originAddress: b.origenAddress || null,
    pickup: latLng(b.origenX, b.origenY),
    destinationAddress: hasDestination ? b.destiAddress || null : null,
    hasDestination,
    dropoff: hasDestination ? latLng(b.destiX, b.destiY) : null,
    plannedRoute: hasDestination ? b.recorregutEstimat || null : null,
    tracking: b.tracking || null,
    estimatedPrice:
      hasDestination && b.importEstimatMin != null ? { min: b.importEstimatMin, max: b.importEstimatMax } : null,
    finalPrice: positive(b.import),
    amountCharged: b.import == null || b.import === '' || !Number.isFinite(+b.import) ? null : +b.import,
    estimatedDistance: (hasDestination && b.distanciaEstimada) || null,
    estimatedDuration: (hasDestination && b.duradaEstimada) || null,
    realDistance: positive(b.realDistance),
    realDuration: b.realDuration || null,
    vehicle: [b.marca, b.matricula].filter(Boolean).join(' · '),
    vehicleMake: b.marca || null,
    plate: b.matricula || null,
    createdAt: b.dataCreacio || null,
    paymentMethod: b.metodePagament ?? null,
    assignedAt: b.dataAssignacio || null,
    finishedAt: b.dataFinalitzacio || null,
    cancelledAt: b.dataCancelacio || null,
    operatorNote: note || null,
  };
}

/**
 * True once a taxi has been assigned and the trip is not over yet.
 * @param {Pick<Booking, 'status' | 'assignedAt'>} b
 */
export function isTaxiAssigned(b) {
  if (isFinalStatus(b.status)) return false;
  return Boolean(b.assignedAt) || (b.status != null && b.status >= STATUS.ON_THE_WAY);
}

/**
 * GET /booking/user/{id}/active: the user's bookings that have not ended, from any channel (this app, the
 * official app, or a phone call). Each entry only has the id, status, date, addresses and service name;
 * GET /booking/{id} has the rest. Active bookings are not in the history until they end.
 * @param {any} raw @returns {Booking[]}
 */
export function normalizeActiveBookings(raw) {
  const list = Array.isArray(raw) ? raw : raw?.booking || [];
  return list.map(normalizeBooking).filter((/** @type {Booking} */ b) => b.id != null && !isFinalStatus(b.status));
}

/** GET /booking-rent/user/{id}. @param {any} raw @returns {Booking[]} */
export function normalizeHistory(raw) {
  return (raw?.booking || []).map(normalizeBooking);
}

/** @param {I18nText | null} text @param {string} locale @returns {string} */
export function pickText(text, locale) {
  return (text && (text[locale] || text.es || text.en)) || '';
}

/**
 * GET /users/{id}: the name to greet the user by, or null when the profile has none. With the surnames
 * in `cognoms`, `nom` is the given name, kept whole ("Maria Dolors"). With `cognoms` empty, as is common,
 * `nom` may hold the whole name, so only its first word is used.
 * @param {any} user @returns {string | null}
 */
export function greetingName(user) {
  const name = typeof user?.nom === 'string' ? user.nom.trim().replace(/\s+/g, ' ') : '';
  if (!name) return null;
  const hasSurnames = typeof user.cognoms === 'string' && user.cognoms.trim() !== '';
  return hasSurnames ? name : name.split(' ')[0];
}
