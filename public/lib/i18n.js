// UI texts by key, in the chosen locale, with Catalan as the fallback for anything not translated.
import { MESSAGES } from './strings.js';

export const FALLBACK_LOCALE = 'ca';

let current = FALLBACK_LOCALE;

/** @param {string} code */
export function setLocale(code) {
  current = code;
}

export function getLocale() {
  return current;
}

/**
 * The text for key in the current locale, else in Catalan, else the key itself.
 * @param {string} key
 * @param {Record<string, unknown>} [params] values for the {name} placeholders
 * @returns {string}
 */
export function t(key, params = {}) {
  /** @type {Record<string, Record<string, string>>} */
  const all = MESSAGES;
  const msg = all[current]?.[key] ?? all[FALLBACK_LOCALE][key];
  if (msg === undefined) return key;
  return msg.replace(/\{(\w+)\}/g, (whole, name) => (name in params ? String(params[name]) : whole));
}

/** @param {unknown} code a booking status code from the API */
export function statusLabel(code) {
  const key = `status.${code}`;
  const label = t(key);
  return label === key ? t('status.unknown', { code: code ?? '?' }) : label;
}

// A rough age for "updated … ago": seconds under a minute, then whole minutes.
/** @param {number} ms */
export function ageText(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? t('age.seconds', { n: s }) : t('age.minutes', { n: Math.floor(s / 60) });
}

/** @param {unknown} code a payment method code from the API */
export function paymentLabel(code) {
  const key = `payment.${code}`;
  const label = t(key);
  return label === key ? '' : label;
}

// Attributes that hold texts, besides the element's own text (data-i18n).
const ATTRIBUTES = ['placeholder', 'title', 'aria-label'];

/**
 * Writes the current locale's texts into every element marked with data-i18n (its text) or
 * data-i18n-placeholder, data-i18n-title, data-i18n-aria-label (that attribute).
 * @param {ParentNode} root
 */
export function translatePage(root) {
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(/** @type {HTMLElement} */ (el).dataset.i18n ?? '');
  });
  for (const attr of ATTRIBUTES) {
    root.querySelectorAll(`[data-i18n-${attr}]`).forEach((el) => {
      el.setAttribute(attr, t(el.getAttribute(`data-i18n-${attr}`) ?? ''));
    });
  }
}
