// The countries offered for an SMS login, each with its calling code.
// The four most common are written here and show at once. The rest come from libphonenumber-js's data file,
// fetched in the background only while the login is on screen.
// Names are not written anywhere: the browser knows them in every language (Intl.DisplayNames).

// Where most passengers' phones are from: listed first, in this order. The first is the one preselected.
/** @type {Record<string, string>} country code → calling code */
export const FREQUENT_COUNTRIES = { ES: '34', AD: '376', FR: '33', PT: '351' };

// libphonenumber-js's data only (no code runs from it), pinned like Leaflet: this URL and hash, and the
// devDependency the tests read. Update all three together.
export const METADATA_URL = 'https://unpkg.com/libphonenumber-js@1.13.16/metadata.min.json';
export const METADATA_INTEGRITY = 'sha384-MXm9IImlOB+JvdayQXVQyThN6X2BOJAHO2YyMRwWgrjD3fTtZiNZJkOTcDj9F+m6';

/**
 * Every country's calling code, from libphonenumber-js's metadata: its `country_calling_codes` lists the
 * countries under each code.
 * @param {any} metadata the parsed metadata.min.json
 * @returns {Record<string, string>} country code → calling code
 */
export function callingCodes(metadata) {
  /** @type {Record<string, string>} */
  const codes = {};
  const byCode = metadata?.country_calling_codes;
  if (byCode && typeof byCode === 'object') {
    for (const [prefix, countries] of Object.entries(byCode)) {
      if (!/^[1-9]\d{0,2}$/.test(prefix) || !Array.isArray(countries)) continue;
      for (const iso of countries) if (/^[A-Z]{2}$/.test(iso)) codes[iso] = prefix;
    }
  }
  if (!Object.keys(codes).length) throw new Error('no calling codes in the metadata');
  return codes;
}

/**
 * @typedef {object} Country
 * @property {string} iso ISO 3166 code
 * @property {string} prefix calling code, digits only
 * @property {string} name in the locale asked for
 * @property {string} flag the flag emoji (two regional indicator letters; drawn as the letters where there are no flag emojis)
 * @property {string} label what the list shows: "🇪🇸 Espanya (+34)"
 */

/**
 * The countries to offer: the frequent ones first, then every other country in `codes` by name.
 * @param {string} locale
 * @param {Record<string, string> | null} [codes] every country's calling code, once loaded
 * @returns {{ frequent: Country[], others: Country[] }}
 */
export function countryList(locale, codes = null) {
  /** @type {(iso: string) => string} */
  let nameOf = (iso) => iso;
  let collator = new Intl.Collator();
  try {
    const names = new Intl.DisplayNames([locale], { type: 'region' });
    nameOf = (iso) => names.of(iso) ?? iso;
    collator = new Intl.Collator(locale);
  } catch {
    // A locale the browser rejects, or no names at all: the codes are still better than no list
  }
  /** @type {(iso: string, prefix: string) => Country} */
  const country = (iso, prefix) => {
    const name = nameOf(iso);
    // The regional indicator letters sit at the same distance from A as the code's own letters
    const flag = String.fromCodePoint(...[...iso].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65));
    return { iso, prefix, name, flag, label: `${flag} ${name} (+${prefix})` };
  };
  const frequent = Object.entries(FREQUENT_COUNTRIES).map(([iso, prefix]) => country(iso, prefix));
  const others = Object.entries(codes ?? {})
    .filter(([iso]) => !(iso in FREQUENT_COUNTRIES))
    .map(([iso, prefix]) => country(iso, prefix))
    .sort((a, b) => collator.compare(a.name, b.name));
  return { frequent, others };
}
