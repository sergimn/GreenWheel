// The popup shown before a booking is sent: a last look at what will be booked, short address texts
// for the driver ("Street, Number - City") instead of Nominatim's long names, and the choice to give
// no destination. The map points never change here, only the texts sent with them. No DOM here:
// app.js draws the popup.
import { formatDistance, formatPrice } from './format.js';
import { pickText } from './model.js';

/** @typedef {import('./model.js').Point} Point */
/** @typedef {import('./model.js').Service} Service */
/** @typedef {import('./model.js').RouteInfo} RouteInfo */
/** @typedef {{ key: string, text: string }} SavedLabel  a label typed in the popup, for the point at key */

/** The longest address text the popup sends, in characters. */
export const LABEL_MAX = 100;

// A house number as OpenStreetMap (through Nominatim) and the official app write it: "79", "5B", "5 B",
// "5 bis", or "s/n" for a building with none. Several are joined by "-", "/" or ";": "12-14", "12;14".
const ONE_NUMBER = String.raw`(?:\d+\s*[a-z]?(?:\s*(?:bis|ter))?|s\/n)`;
const HOUSE_NUMBER = new RegExp(String.raw`^${ONE_NUMBER}(?:\s*[-–/;]\s*${ONE_NUMBER})*$`, 'i');
// What a point is called when no street address was found for it: "41.37900, 2.14040".
const COORDINATES = /^-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?$/;

// A text already in the short shape, as a past booking has it: "Carrer de Sants, 79 - Barcelona".
const SHORT_ADDRESS = /^[^,]+(?:, [^,]+)? - [^,]+$/;

/**
 * The parts of Nominatim's structured address (addressdetails=1) the short address reads.
 * @typedef {Partial<Record<typeof STREET_KEYS[number] | typeof CITY_KEYS[number] | 'house_number', string>>} AddressParts
 */
// Where Nominatim puts the street's name: `road` for nearly every street, pedestrian ones included.
// A point on a square with no road comes with `square`. The rest are in case a path has no road.
const STREET_KEYS = /** @type {const} */ (['road', 'pedestrian', 'square', 'footway', 'path', 'cycleway']);
// The place's size decides its key, so the first one present is taken, largest first. A small town
// has no `city`: it comes as `town` or `village`. `municipality` is the last resort.
const CITY_KEYS = /** @type {const} */ (['city', 'town', 'village', 'municipality']);

/** A label as it is sent: one line, no spaces around it, at most LABEL_MAX characters. @param {unknown} text */
export function cleanLabel(text) {
  return String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, LABEL_MAX)
    .trim();
}

/**
 * A short name for an address, for the driver: the place's name, or its street and number. Nominatim
 * names go from the most precise part to the country:
 *   "79, Carrer de Sants, Sants, Sants-Montjuïc, Barcelona, …, 08014, España" → "Carrer de Sants, 79"
 *   "Estació de Sants, Plaça dels Països Catalans, la Bordeta, …" → "Estació de Sants"
 * An address written street first keeps its number: "Carrer de Sants, 79, Barcelona" → "Carrer de Sants, 79".
 * @param {string | null | undefined} address
 */
export function suggestLabel(address) {
  const text = cleanLabel(address);
  if (COORDINATES.test(text) || SHORT_ADDRESS.test(text)) return text;
  const parts = String(address ?? '')
    .split(',')
    .map(cleanLabel)
    .filter(Boolean);
  // Nominatim's order: the house number before the street, or several numbers split by commas ("12, 14").
  const numbers = [];
  while (numbers.length < parts.length - 1 && HOUSE_NUMBER.test(parts[numbers.length])) {
    numbers.push(parts[numbers.length]);
  }
  if (numbers.length) return cleanLabel(`${parts[numbers.length]}, ${numbers.join(', ')}`);
  if (parts.length > 1 && HOUSE_NUMBER.test(parts[1])) return cleanLabel(`${parts[0]}, ${parts[1]}`);
  return parts[0] ?? '';
}

/**
 * The address as the driver reads it, from Nominatim's structured address: "Street, Number - City".
 *   { road: 'Carrer de Sants', house_number: '79', city: 'Barcelona' } → "Carrer de Sants, 79 - Barcelona"
 * No number when the place has none. The city is `city`, else `town`, else `village`, else
 * `municipality`, and is left out when none is given. With no street, the name suggestLabel finds
 * in the long name stands in for it: "Torre Baró - Barcelona".
 *
 * named: the place was chosen by its name, in a search. With no house number its name then goes in
 * place of the street, which for a station or a hospital is often a service road or a platform:
 * "Estació de Sants - Barcelona". Not for a point picked on the map, where the name is only that of
 * whatever is nearest.
 * @param {{ display_name?: string | null, name?: string | null, address?: AddressParts | null } | null | undefined} place a Nominatim answer
 * @param {{ named?: boolean }} [options]
 */
export function driverAddress(place, { named = false } = {}) {
  const parts = place?.address ?? {};
  /** @param {readonly (keyof AddressParts)[]} keys */
  const first = (keys) => keys.map((k) => cleanLabel(parts[k])).find(Boolean) ?? '';
  const street = first(STREET_KEYS);
  // Several numbers come as "12,14" or "12;14": joined by "-", so the text has only the one comma.
  const number = cleanLabel(parts.house_number).replace(/\s*[,;]\s*/g, '-');
  const city = first(CITY_KEYS);
  const name = named && !number ? cleanLabel(place?.name) : '';
  const where = name || street || suggestLabel(place?.display_name);
  if (!where || COORDINATES.test(where)) return where;
  const tail = (number && !name ? `, ${number}` : '') + (city && city !== where ? ` - ${city}` : '');
  // A name too long to fit is the part cut, so the number and the city stay.
  return cleanLabel(where.slice(0, Math.max(0, LABEL_MAX - tail.length)).trim() + tail);
}

/**
 * The label suggested for a point: its short address when Nominatim gave one, else the short name
 * read from its long address.
 * @param {Point} point
 */
export function suggestFor(point) {
  return point.label || suggestLabel(point.address);
}

/** @param {{ x: string, y: string }} p */
export const pointKey = (p) => `${p.x},${p.y}`;

/** The trip from origin to destination, as one key. @param {{ x: string, y: string }} origin @param {{ x: string, y: string }} destination */
export const tripKey = (origin, destination) => `${pointKey(origin)}>${pointKey(destination)}`;

/**
 * The label the popup shows for a point: the one typed for this same point before, else the suggestion.
 * @param {Point} point @param {SavedLabel | null} saved
 */
export function labelFor(point, saved) {
  return saved && saved.key === pointKey(point) ? saved.text : suggestFor(point);
}

/**
 * What to keep of a label typed in the popup. Nothing when it is the suggestion, so a point whose
 * address changes gets the new suggestion. A field left empty is kept too: it sends the full address.
 * @param {Point} point @param {string} text
 * @returns {SavedLabel | null}
 */
export function rememberLabel(point, text) {
  const label = cleanLabel(text);
  return label === suggestFor(point) ? null : { key: pointKey(point), text: label };
}

/**
 * The points as they are booked: the same coordinates, with the popup's labels as the addresses the
 * driver reads. A blank label sends the full address. No destination when the passenger will tell
 * the driver, or when the trip has none.
 * @param {{ origin: Point, destination: Point | null, originLabel: string, destinationLabel: string, noDestination: boolean }} p
 * @returns {{ origin: Point, destination: Point | null }}
 */
export function bookedPoints({ origin, destination, originLabel, destinationLabel, noDestination }) {
  /** @param {Point} p @param {string} label @returns {Point} */
  const labelled = (p, label) => ({ x: p.x, y: p.y, address: cleanLabel(label) || p.address });
  return {
    origin: labelled(origin, originLabel),
    destination: noDestination || !destination ? null : labelled(destination, destinationLabel),
  };
}

/**
 * The chosen service as the popup shows it: its name, the price, and a line with its size, the
 * distance and how it is paid. With no destination there is no route, so the meter sets the price.
 * @param {object} p
 * @param {Service} p.service
 * @param {Partial<RouteInfo>} p.route
 * @param {boolean} p.noDestination
 * @param {string} p.locale
 * @param {(key: string, params?: Record<string, unknown>) => string} p.t
 */
export function confirmSummary({ service, route, noDestination, locale, t }) {
  const facts = [t('service.capacity', { people: service.people ?? '?', luggage: service.luggage ?? '?' })];
  if (!noDestination && route.distance) facts.push(formatDistance(route.distance, locale));
  facts.push(t('confirm.cash'));
  return {
    name: pickText(service.title, locale) || t('service.fallbackTitle', { id: service.id }),
    price: noDestination ? t('confirm.meterPrice') : formatPrice(service),
    facts: facts.join(' · '),
  };
}
