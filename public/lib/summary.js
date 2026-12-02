// The summary shown on the booking screen when a trip finishes: what it cost against the estimate,
// how it is paid, and how far and long it was. No DOM here.
import { formatDistance, formatDuration, formatEuroRange, formatEuros } from './format.js';
import { PAYMENT } from './model.js';

/** @typedef {import('./model.js').Booking} Booking */

/**
 * @typedef {object} TripSummary  each line is a ready text, or '' when the API gave nothing for it
 * @property {string | number} id
 * @property {string} price  "Preu final 12,95 €"
 * @property {string} estimate  "dins l'estimació 11,70 – 14,60 €"
 * @property {string} payment  "En efectiu al taxista"
 * @property {string} distance  "4,10 km"
 * @property {string} duration  "19 min des que el taxi va arribar"
 */

/**
 * @param {Booking} b a finished booking
 * @param {string} locale
 * @param {(key: string, params?: Record<string, unknown>) => string} t
 * @param {(code: unknown) => string} paymentLabel
 * @returns {TripSummary}
 */
export function tripSummary(b, locale, t, paymentLabel) {
  const price = formatEuros(b.finalPrice, locale);
  return {
    id: b.id,
    price: price ? t('summary.price', { price }) : '',
    estimate: estimateLine(b, locale, t),
    payment: b.paymentMethod === PAYMENT.CASH ? t('summary.cash') : paymentLabel(b.paymentMethod),
    distance: b.realDistance != null ? formatDistance(b.realDistance, locale) : '',
    // realDuration counts from the taxi's arrival at the door, not from boarding.
    duration: formatDuration(b.realDuration) ? t('summary.duration', { duration: formatDuration(b.realDuration) }) : '',
  };
}

/**
 * The final price against the estimate: within, above or below it.
 * @param {Booking} b @param {string} locale @param {(key: string, params?: Record<string, unknown>) => string} t
 */
function estimateLine(b, locale, t) {
  const est = b.estimatedPrice;
  if (!est || b.finalPrice == null) return '';
  const min = +est.min;
  const max = +est.max;
  const final = +b.finalPrice;
  if (![min, max, final].every(Number.isFinite)) return '';
  const range = formatEuroRange(min, max, locale);
  const key = final > max ? 'summary.aboveEstimate' : final < min ? 'summary.belowEstimate' : 'summary.withinEstimate';
  return t(key, { range });
}
