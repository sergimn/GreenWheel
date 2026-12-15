// Green Wheel: static web frontend that calls the Taxi Ecològic REST API directly from the browser.
// No backend of our own. Configuration lives in config.js.
//
// This file holds the screens' behaviour and wires it to the page. The pieces without DOM access live
// in lib/ and have unit tests: the API client (api.js), the API's data shapes (model.js), request
// bodies (booking.js), storage (storage.js) and texts (i18n.js, strings.js).
import { createApi, pickTokens } from './lib/api.js';
import { buildBookingRequest, buildEstimateQuery } from './lib/booking.js';
import {
  bookedPoints,
  cleanLabel,
  confirmSummary,
  labelFor,
  rememberLabel,
  driverAddress,
  suggestFor,
  tripKey,
} from './lib/confirm.js';
import { callingCodes, countryList, METADATA_INTEGRITY, METADATA_URL } from './lib/countries.js';
import {
  escapeHtml,
  exportableSession,
  formatDate,
  formatDistance,
  formatDuration,
  formatEuroRange,
  formatEuros,
  formatPrice,
  CITY_BOX,
  METRO_BOX,
  mergeSearchHits,
  nominatimReverseUrl,
  nominatimSearchUrl,
  parseActiveBooking,
  parseLineString,
  quoteMatches,
  resolveLocale,
  shortAddress,
} from './lib/format.js';
import { alertFor, alertsState, DEFAULT_TITLE, pageTitle } from './lib/alerts.js';
import {
  ageText,
  getLocale,
  paymentLabel,
  setLocale as setI18nLocale,
  statusLabel,
  t,
  translatePage,
} from './lib/i18n.js';
import {
  greetingName,
  isFinalStatus,
  isTaxiAssigned,
  normalizeActiveBookings,
  normalizeBooking,
  normalizeEstimate,
  normalizeHistory,
  pickText,
  statusTone,
} from './lib/model.js';
import { createPoller } from './lib/poller.js';
import { formatElapsed, searchDuration, searchHintKey, searchSeconds } from './lib/search.js';
import { KEYS, readItem, readJson, removeItem, writeItem, writeJson } from './lib/storage.js';
import { PHASE, phaseStep, stepStates, tripStatus } from './lib/trip.js';
import {
  approachText,
  assignmentText,
  cleanTrail,
  formatPlate,
  isPositionStale,
  notePosition,
  positionAgeText,
} from './lib/approach.js';
import {
  addCenterControl,
  addOsmTiles,
  BARCELONA,
  centerOnTaxi,
  clearTracking,
  drawRoute,
  drawTracking,
  drawTripMap,
  noTracking,
  setTaxiStale,
  watchUserMoves,
} from './map.js';
import { tripLegendKey, tripLines } from './lib/history.js';
import { tripSummary } from './lib/summary.js';
import { appVersion, commitPullsUrl, prOfCommit } from './lib/version.js';
import { setSignedIn, showView } from './views.js';

/** @typedef {import('./lib/api.js').Session} Session */
/** @typedef {import('./lib/model.js').Point} Point */
/** @typedef {import('./lib/model.js').Service} Service */
/** @typedef {import('./lib/model.js').RouteInfo} RouteInfo */
/** @typedef {import('./lib/model.js').Booking} Booking */
/** @typedef {'origin' | 'destination'} PointKind */
/** @typedef {import('./lib/confirm.js').SavedLabel} SavedLabel */

const CFG = window.GW_CONFIG || {};
const CLIENT_ID = CFG.clientId || 'app';
// Screen-reader announcements are emptied after this, so an old one is never read again later.
const ANNOUNCE_CLEAR_MS = 5000;
// While no booking is tracked, how often to ask the API for active ones (made by phone, in another app or tab).
const ACTIVE_CHECK_MS = 45000;

const state = {
  /** @type {Session | null} */
  session: null,
  /** @type {Point | null} */
  origin: null,
  /** @type {Point | null} */
  destination: null,
  /** @type {PointKind | null} the next map click sets this point */
  pickMode: null,
  /** @type {Service[]} */
  services: [],
  /** @type {Partial<RouteInfo>} */
  route: {},
  /** @type {Service | null} */
  selectedService: null,
  /** @type {string | number | null} */
  bookingId: null,
  /** @type {import('./lib/trip.js').Phase | null} the live booking's phase as last shown */
  phase: null,
  cancelling: false, // PUT /booking/{id}/cancel sent, no answer yet: polling is stopped
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  announceTimer: undefined,
  /** @type {import('./lib/poller.js').Poller | null} follows the active booking */
  poller: null,
  /** @type {ReturnType<typeof setInterval> | null} keeps "Actualitzat fa …" current */
  freshnessTimer: null,
  /** @type {ReturnType<typeof setInterval> | null} */
  activeTimer: null,
  activeSeq: 0, // bumped for each active-bookings check, so only the latest answer is shown
  /** @type {string | null} the booking that just ended here, in case the active list still has it */
  endedId: null,
  /** @type {string | null} the tracked booking whose trip is drawn and summarised */
  shownTripId: null,
  /** @type {string | null} the booking whose operator note was folded when its taxi was assigned */
  noteFoldedFor: null,
  restoredTrip: false, // the trip's points were put on screen from the booking, after a reload or a resume
  /** @type {{ prefix: string, phone: string } | null} */
  smsIdentity: null,
  /** @type {any} the Leaflet map of the booking screen */
  map: null,
  /** @type {Partial<Record<PointKind, any>>} */
  markers: {},
  /** @type {any} */
  routeLine: null,
  tracking: noTracking(),
  /** @type {import('./lib/approach.js').PositionSeen | null} when this page saw the taxi's position change */
  positionSeen: null,
  /** @type {[number, number] | null} the active booking's pickup, for the approach view */
  pickup: null,
  /** @type {HTMLButtonElement | null} the map's "Centra el taxi" button */
  centerBtn: null,
  approachDistance: '', // "A uns 100 m" while approaching, else empty
  /** @type {ReturnType<typeof setInterval> | null} ages the taxi's position between polls */
  ageTimer: null,
  /** @type {any} the Leaflet map in the history detail */
  tripMap: null,
  /** @type {{ origin: Point, destination: Point | null } | null} the points the shown prices were asked for */
  quote: null,
  estimateSeq: 0, // bumped whenever the quote is reset, so a late estimate is dropped
  searchSeq: { origin: 0, destination: 0 }, // same idea for address searches
  pickSeq: { origin: 0, destination: 0 }, // and for map clicks and geolocation waiting on an address
  bookingInFlight: false, // POST /booking sent, no answer yet
  cancelRequested: false, // our cancel PUT was sent for the tracked booking
  // The search timer. pageOnly: count from seenSince even once createdAt is known (after a card
  // payment, createdAt is from before it).
  /** @type {{ createdAt: string | null, seenSince: number, pageOnly: boolean, timer: ReturnType<typeof setInterval> | null }} */
  wait: { createdAt: null, seenSince: 0, pageOnly: false, timer: null },
  /** @type {string | number | null} the service of a booking that found no taxi, chosen again for Torna-ho a provar */
  retryServiceId: null,
  /** @type {Partial<Record<PointKind, ReturnType<typeof setTimeout>>>} */
  searchTimers: {},
  /** @type {string | number | null} the finished booking the summary shows */
  summaryBookingId: null,
  /**
   * The popup Reserva opens: the points it shows, the labels typed for points (kept while the points stay),
   * and the trip the passenger chose to send with no destination.
   * @type {{ points: { origin: Point, destination: Point | null } | null, origin: SavedLabel | null, destination: SavedLabel | null, noDestinationTrip: string | null }}
   */
  confirm: { points: null, origin: null, destination: null, noDestinationTrip: null },
};

// True while a booking is being sent or is active: the trip can't be changed then.
const tripBusy = () => Boolean(state.bookingId || state.bookingInFlight);

const api = createApi({
  baseUrl: CFG.apiUrl || 'https://booking.taxiecologic.com/api',
  clientId: CLIENT_ID,
  clientSecret: CFG.clientSecret || '',
  getSession: () => state.session,
  setSession: (session) => {
    state.session = session;
    writeJson(KEYS.session, session);
  },
  // The server no longer accepts this session: stop everything that polls and ask to sign in again.
  onSessionEnded: (reason) => {
    if (!state.session) return;
    // Another tab of this browser may have refreshed the tokens first: take its new ones instead.
    const stored = /** @type {Session | null} */ (readJson(KEYS.session));
    if (
      stored?.access_token &&
      stored.access_token !== state.session.access_token &&
      String(stored.userId) === String(state.session.userId)
    ) {
      state.session = stored;
      return;
    }
    logout();
    setError('login-error', t(reason === 'elsewhere' ? 'login.endedElsewhere' : 'login.rejected'));
  },
});

/**
 * The element for a selector. Typed loosely: the selectors are this app's own markup.
 * @param {string} sel
 * @returns {any}
 */
const $ = (sel) => document.querySelector(sel);

/** @param {string} id @param {string} msg */
function setError(id, msg) {
  const el = /** @type {HTMLElement} */ (document.getElementById(id));
  el.textContent = msg;
  el.classList.toggle('hidden', !msg);
}

/** @param {unknown} err */
const errorText = (err) => (err instanceof Error ? err.message : String(err));

// ---------- auth flows ----------

/** @param {any} tokens a token response */
async function finishLogin(tokens) {
  const session = pickTokens(tokens);
  state.session = session;
  try {
    session.user = await api.request(`/users/${encodeURIComponent(session.userId)}`);
  } catch {
    session.user = null; // not needed for booking
  }
  if (state.session !== session) return; // the server refused the new token: the login is back
  writeJson(KEYS.session, session);
  enterBooking();
}

/** @param {SubmitEvent} e */
async function onSmsSend(e) {
  e.preventDefault();
  // Enter in the code field submits this form too: there it means Entra, not a new SMS
  if (document.activeElement === $('#code-row input')) return onSmsVerify();
  setError('login-error', '');
  const f = new FormData(/** @type {HTMLFormElement} */ (e.target));
  const prefix = String(f.get('prefix')).trim();
  const phone = String(f.get('phone')).trim();
  try {
    await api.sendSmsCode({ prefix, phone, locale: getLocale() });
    state.smsIdentity = { prefix, phone };
    $('#code-row').classList.remove('hidden');
    $('#verify-sms-btn').classList.remove('hidden');
  } catch (err) {
    setError('login-error', t('login.sendFailed', { error: errorText(err) }));
  }
}

async function onSmsVerify() {
  setError('login-error', '');
  if (!state.smsIdentity) return setError('login-error', t('login.askCodeFirst'));
  // The code field has no name, so the browser keeps no history of past codes
  const code = /** @type {HTMLInputElement} */ ($('#code-row input')).value.trim();
  try {
    const tokens = await api.requestToken({
      grant_type: 'password',
      username: `${state.smsIdentity.prefix}@${state.smsIdentity.phone}`,
      password: code,
    });
    await finishLogin(tokens);
  } catch (err) {
    setError('login-error', t('login.codeFailed', { error: errorText(err) }));
  }
}

/** @param {SubmitEvent} e */
async function onPasswordLogin(e) {
  e.preventDefault();
  setError('login-error', '');
  const f = new FormData(/** @type {HTMLFormElement} */ (e.target));
  try {
    const tokens = await api.requestToken({
      grant_type: 'password',
      username: String(f.get('email')),
      password: String(f.get('password')),
    });
    await finishLogin(tokens);
  } catch (err) {
    setError('login-error', t('login.failed', { error: errorText(err) }));
  }
}

function logout() {
  leaveTrip(); // the stored booking stays, so the same user picks it up again after signing in
  stopActiveChecks();
  forgetConfirmChoices();
  state.session = null;
  removeItem(KEYS.session);
  renderGreeting(); // the next account must not see this one's name, even for a moment
  showAlertsNote('');
  showLogin();
}

// ---------- screens ----------

function showLogin() {
  showView('login');
  void loadCountries();
  setSignedIn(false);
  renderAlertsButton();
}

function showBooking() {
  stopLoadingCountries();
  showView('booking');
  setSignedIn(true);
  renderGreeting();
  renderAlertsButton();
  initMap();
  setTimeout(() => state.map.invalidateSize(), 0);
}

// "Hola …" from the profile; nothing when it has no name or could not be loaded.
function renderGreeting() {
  const name = greetingName(state.session?.user);
  const el = $('#greeting');
  el.textContent = name ? t('trip.greeting', { name }) : '';
  el.classList.toggle('hidden', !name);
}

/**
 * Keeps a profile that has just loaded, on the session now in use: a token refresh may have replaced the
 * session object meanwhile, so only a sign-out or another account drops it.
 * @param {unknown} userId the account the profile was asked for
 * @param {any} user
 */
function storeProfile(userId, user) {
  const current = state.session;
  if (!current || String(current.userId) !== String(userId)) return;
  current.user = user;
  writeJson(KEYS.session, current);
  renderGreeting();
}

// A saved session whose profile could not be loaded when signing in: try again, quietly.
async function loadMissingProfile() {
  const session = state.session;
  if (!session || session.user) return;
  try {
    storeProfile(session.userId, await api.request(`/users/${encodeURIComponent(session.userId)}`));
  } catch {
    // not needed for booking
  }
}

// After signing in or loading a saved session: follow the stored booking, and look for others.
function enterBooking() {
  showBooking();
  resumeActiveBooking();
  checkActiveBookings();
  startActiveChecks();
}

function showHistory() {
  showView('history');
  loadHistory();
}

// Back to booking from history or the session screen: the map keeps its points.
function backToBooking() {
  showView('booking');
  if (state.map) setTimeout(() => state.map.invalidateSize(), 0);
}

// ---------- map and points ----------

function initMap() {
  if (state.map) return;
  state.map = addOsmTiles(L.map('map').setView(BARCELONA, 13));
  // Only moves made while a taxi is shown count: earlier ones were about the addresses.
  watchUserMoves(state.map, () => {
    if (state.tracking.car) state.tracking.follow = false;
  });
  state.centerBtn = addCenterControl(state.map, () => {
    state.tracking.follow = true;
    centerOnTaxi(state.map, state.tracking, approaching() ? state.pickup : null);
  });
  state.map.on('click', async (/** @type {any} */ e) => {
    if (!state.pickMode) return;
    const kind = state.pickMode;
    setPickMode(null);
    const { lat, lng } = e.latlng;
    const token = ++state.pickSeq[kind];
    resetQuote(); // the shown prices are for the point being replaced
    $('#map-hint').textContent = t('map.findingAddress');
    const place = await reverseGeocode(lat, lng);
    // Dropped if the field was changed meanwhile, a booking started, or the user signed out.
    if (token !== state.pickSeq[kind] || tripBusy() || !state.session) return;
    setPoint(kind, { lat, lng, address: place?.address ?? null, label: place?.label });
    $('#map-hint').textContent = t('map.pointChosen');
  });
}

/** @param {PointKind | null} kind the next map click sets that point */
function setPickMode(kind) {
  state.pickMode = kind;
  document
    .querySelectorAll('[data-pick]')
    .forEach((b) => b.setAttribute('aria-pressed', String(/** @type {HTMLElement} */ (b).dataset.pick === kind)));
  $('#map').classList.toggle('picking', Boolean(kind));
  $('#map-hint').textContent = kind
    ? t(kind === 'origin' ? 'map.pickOrigin' : 'map.pickDestination')
    : t('trip.defaultHint');
}

// label: the short address for the driver, when the place came from Nominatim with its parts.
/** @param {PointKind} kind @param {{ lat: number, lng: number, address: string | null, label?: string }} p */
function setPoint(kind, { lat, lng, address, label }) {
  state.pickSeq[kind]++;
  /** @type {Point} */
  const point = { x: String(lng), y: String(lat), address: address || `${lat.toFixed(5)}, ${lng.toFixed(5)}` };
  if (address && label) point.label = label;
  state[kind] = point;
  $(`[name="${kind}"]`).value = point.address;
  clearResults(kind);
  state.markers[kind]?.remove();
  const marker = L.marker([lat, lng], {
    title: t(kind === 'origin' ? 'trip.origin' : 'trip.destination'),
    draggable: true,
  }).addTo(state.map);
  // While the marker is being moved, the shown prices no longer match it.
  marker.on('dragstart', resetQuote);
  marker.on('dragend', async () => {
    // Use the new coordinates straight away, so nothing can be priced or booked for the old ones.
    const p = marker.getLatLng();
    setPoint(kind, { lat: p.lat, lng: p.lng, address: null });
    const moving = /** @type {Point} */ (state[kind]);
    moving.addressPending = true; // Reserva waits for the street address
    const token = state.pickSeq[kind];
    const moved = await reverseGeocode(p.lat, p.lng);
    moving.addressPending = false;
    // On a failed lookup the coordinates stay as the address, as for a map click.
    if (!moved || token !== state.pickSeq[kind] || tripBusy()) return;
    moving.address = moved.address; // same point, so the prices still apply
    if (moved.label) moving.label = moved.label;
    $(`[name="${kind}"]`).value = moved.address;
  });
  state.markers[kind] = marker;
  hideNoTaxi(); // a new trip, so the last one's result no longer applies
  resetQuote();
  refreshEstimateButton();
  if (state.origin && state.destination) getEstimate();
}

/** @param {PointKind} kind */
function clearPoint(kind) {
  state.pickSeq[kind]++;
  state[kind] = null;
  state.markers[kind]?.remove();
  delete state.markers[kind];
  hideNoTaxi();
  resetQuote();
  refreshEstimateButton();
}

// Drops the prices, the chosen service and the route, so nothing can be booked for old points. The
// popup before booking shows them, so it closes too.
function resetQuote() {
  closeConfirm();
  state.estimateSeq++;
  state.quote = null;
  state.services = [];
  state.route = {};
  state.selectedService = null;
  state.routeLine?.remove();
  state.routeLine = null;
  $('#services').innerHTML = '';
  $('#book-btn').classList.add('hidden');
  $('#book-btn').disabled = true;
  setBookLabel('trip.book');
  setError('booking-error', '');
}

/** A place's full name and the short address suggested for the driver. @typedef {{ address: string, label: string }} PlaceName */

/** @param {number} lat @param {number} lng @returns {Promise<PlaceName | null>} */
async function reverseGeocode(lat, lng) {
  try {
    const r = await fetch(nominatimReverseUrl(lat, lng));
    const j = await r.json();
    return j.display_name ? { address: j.display_name, label: driverAddress(j) } : null;
  } catch {
    return null;
  }
}

/** @typedef {{ display_name: string, name?: string, lat: string, lon: string, osm_type: string, osm_id: number, address?: import('./lib/confirm.js').AddressParts }} SearchHit */

// City results first, then the rest of the metro area, without repeats.
/** @param {string} q @returns {Promise<SearchHit[]>} */
async function searchAddress(q) {
  const [city, metro] = await Promise.all([
    fetch(nominatimSearchUrl(q, CITY_BOX, true)).then((r) => r.json()),
    fetch(nominatimSearchUrl(q, METRO_BOX, false)).then((r) => r.json()),
  ]);
  return mergeSearchHits(city, metro);
}

// ---------- address search ----------

/** @param {PointKind} kind @returns {HTMLElement} */
const resultsBox = (kind) => $(`[data-results="${kind}"]`);

/** @param {PointKind} kind */
function clearResults(kind) {
  clearTimeout(state.searchTimers[kind]);
  state.searchSeq[kind]++; // a search still in flight will not show its results
  resultsBox(kind).innerHTML = '';
}

// Searches the text in one field and lists the hits under that field.
/** @param {PointKind} kind */
async function searchField(kind) {
  clearTimeout(state.searchTimers[kind]);
  const results = resultsBox(kind);
  const input = $(`[name="${kind}"]`);
  const q = input.value.trim();
  if (!q) return clearResults(kind);
  const seq = ++state.searchSeq[kind];
  results.textContent = t('search.searching');
  try {
    const hits = await searchAddress(q);
    if (seq !== state.searchSeq[kind]) return; // the text changed meanwhile
    results.innerHTML = '';
    if (!hits.length) {
      results.textContent = t('search.noResults');
      return;
    }
    for (const h of hits) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = h.display_name;
      b.addEventListener('click', () => {
        setPoint(kind, { lat: +h.lat, lng: +h.lon, address: h.display_name, label: driverAddress(h, { named: true }) });
        state.map.setView([+h.lat, +h.lon], 15);
        input.blur(); // closes the phone keyboard so the map is visible
      });
      b.addEventListener('keydown', (e) => onResultKey(e, kind, b));
      results.appendChild(b);
    }
  } catch (err) {
    if (seq === state.searchSeq[kind]) results.textContent = t('search.failed', { error: errorText(err) });
  }
}

// Arrow keys move through the hits, Escape goes back to the field.
/** @param {KeyboardEvent} e @param {PointKind} kind @param {HTMLElement} btn */
function onResultKey(e, kind, btn) {
  const input = $(`[name="${kind}"]`);
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    /** @type {HTMLElement | null} */ (btn.nextElementSibling)?.focus();
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    const previous = /** @type {HTMLElement | null} */ (btn.previousElementSibling);
    (previous || input).focus();
  } else if (e.key === 'Escape') {
    clearResults(kind);
    input.focus();
  }
}

/** @param {PointKind} kind */
function onAddressInput(kind) {
  const input = $(`[name="${kind}"]`);
  // The text no longer names the chosen point, so forget the point and its prices.
  const point = state[kind];
  if (point && input.value !== point.address) clearPoint(kind);
  else state.pickSeq[kind]++; // a map click or location lookup still running must not overwrite the text
  // Typing a destination over a trip priced with none: those prices were for booking with no destination.
  if (kind === 'destination' && !state.destination && state.quote) resetQuote();
  refreshEstimateButton(); // a destination typed but not chosen holds Veure preus back
  clearTimeout(state.searchTimers[kind]);
  if (input.value.trim().length < 3) {
    clearResults(kind);
    return;
  }
  // Nominatim allows about one request per second, so wait for a pause in typing.
  state.searchTimers[kind] = setTimeout(() => searchField(kind), 1000);
}

/** @param {KeyboardEvent} e @param {PointKind} kind */
function onAddressKey(e, kind) {
  if (e.key === 'Enter') {
    e.preventDefault();
    searchField(kind);
  } else if (e.key === 'ArrowDown') {
    const first = resultsBox(kind).querySelector('button');
    if (first) {
      e.preventDefault();
      first.focus();
    }
  } else if (e.key === 'Escape') {
    clearResults(kind);
  }
}

function useMyLocation() {
  const box = resultsBox('origin');
  if (!navigator.geolocation) {
    box.textContent = t('locate.unsupported');
    return;
  }
  const btn = $('#locate-btn');
  btn.disabled = true;
  box.textContent = t('locate.searching');
  const token = ++state.pickSeq.origin;
  resetQuote(); // the shown prices are for the origin being replaced
  const stale = () => token !== state.pickSeq.origin || tripBusy() || !state.session;
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      const { latitude: lat, longitude: lng } = pos.coords;
      const place = await reverseGeocode(lat, lng);
      btn.disabled = tripBusy();
      if (stale()) return;
      setPoint('origin', { lat, lng, address: place?.address ?? null, label: place?.label });
      state.map.setView([lat, lng], 16);
    },
    (err) => {
      btn.disabled = tripBusy();
      if (stale()) return;
      box.textContent = t(err.code === err.PERMISSION_DENIED ? 'locate.denied' : 'locate.failed');
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
  );
}

// Only the pickup is needed: with no destination, the passenger tells the driver where to go. A destination
// typed but not chosen from the results (or the map) waits to be chosen, so it isn't silently dropped.
function refreshEstimateButton() {
  const halfTyped = !state.destination && $('[name="destination"]').value.trim() !== '';
  $('#estimate-btn').disabled = !state.origin || halfTyped || tripBusy();
}

// While a booking is active, the trip can't be changed and a second one can't be started.
/** @param {boolean} locked @param {{ keepQuote?: boolean }} [options] keepQuote: leave the prices and Reserva */
function setTripLocked(locked, { keepQuote = false } = {}) {
  if (locked) setPickMode(null);
  for (const kind of /** @type {PointKind[]} */ (['origin', 'destination'])) {
    if (locked) clearResults(kind);
    const dragging = state.markers[kind]?.dragging;
    if (dragging) {
      if (locked) dragging.disable();
      else dragging.enable();
    }
  }
  $('#address-form')
    .querySelectorAll('input, button')
    .forEach((/** @type {HTMLInputElement} */ el) => (el.disabled = locked));
  $('#services').classList.toggle('locked', locked);
  if (locked || !keepQuote) $('#book-btn').classList.add('hidden');
  if (!locked && !keepQuote) resetQuote();
  refreshEstimateButton();
  $('#map-hint').textContent = t(locked ? 'map.tripLocked' : 'trip.defaultHint');
}

// Stops tracking on this page and frees the form, without forgetting the stored booking.
/**
 * @param {{ keepStatus?: boolean, keepTrail?: boolean }} [options] keepStatus: leave the last headline and
 *   steps on screen; keepTrail: leave the taxi's trail on the map, for the trip summary
 */
function leaveTrip({ keepStatus = false, keepTrail = false } = {}) {
  stopPolling();
  stopSearchTimer();
  hideNoTaxi();
  state.bookingId = null;
  state.cancelRequested = false;
  state.phase = null;
  if (!keepTrail) state.tracking = clearTracking(state.tracking);
  state.positionSeen = null;
  state.pickup = null;
  showVehicle(null);
  state.shownTripId = null;
  if (state.restoredTrip) {
    // The points came from the booking, not from this page: start the next trip from a clean form.
    state.restoredTrip = false;
    clearPoint('origin');
    clearPoint('destination');
    $('[name="origin"]').value = '';
    $('[name="destination"]').value = '';
    refreshEstimateButton();
  }
  $('#current-trip').classList.add('hidden');
  $('#current-trip').textContent = '';
  $('#cancel-btn').classList.add('hidden');
  if (!keepStatus) {
    setBookingStatus('', { silent: true });
    announce('', false);
    renderSteps(-1);
    closeTripSummary();
    setTitlePhase(null);
  }
  showPaymentLink(null);
  setTripLocked(false);
}

// The live booking's headline. It is written only when its text changes, and each change is
// announced once to screen readers: urgent ones (the taxi is here, the trip ended) at once, the rest
// politely. Polling rewrites the same text every few seconds, which must not be re-announced.
/** @param {string} text @param {{ urgent?: boolean, silent?: boolean }} [options] */
function setBookingStatus(text, { urgent = false, silent = false } = {}) {
  const line = $('#booking-status');
  if (line.textContent === text) return;
  line.textContent = text;
  announce(silent ? '' : text, urgent);
}

// Puts text in one of the two live regions and empties both soon after. Empty text just empties
// them, so nothing from a trip that ended (or another account's) can be read out later.
/** @param {string} text @param {boolean} urgent */
function announce(text, urgent) {
  clearTimeout(state.announceTimer);
  const polite = $('#booking-announce');
  const assertive = $('#booking-alert');
  polite.textContent = '';
  assertive.textContent = '';
  if (!text) return;
  (urgent ? assertive : polite).textContent = text;
  state.announceTimer = setTimeout(() => announce('', false), ANNOUNCE_CLEAR_MS);
}

// The stepper under the headline: done steps, the current one, hidden when it doesn't apply.
/** @param {number} current index in STEPS, or -1 to hide the stepper */
function renderSteps(current) {
  const list = $('#trip-steps');
  list.classList.toggle('hidden', current < 0);
  const states = stepStates(current);
  list.querySelectorAll('li').forEach((/** @type {HTMLElement} */ li, /** @type {number} */ i) => {
    li.classList.toggle('done', states.at(i) === 'done');
    if (states.at(i) === 'current') li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
  });
}

// The 3DS2 link has its own line, so status updates from polling don't remove it.
/** @param {string | null} url */
function showPaymentLink(url) {
  const box = $('#payment-link');
  box.textContent = '';
  box.classList.toggle('hidden', !url);
  if (!url) return;
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = t('booking.paymentLink');
  box.append(t('booking.paymentNeeded'), a);
}

// The trip is over: forget it and free the form for a new one. The last status line stays.
/** @param {{ keepTrail?: boolean }} [options] keepTrail: a finished trip keeps its trail beside the summary */
function endTrip({ keepTrail = false } = {}) {
  state.endedId = state.bookingId != null ? String(state.bookingId) : null;
  removeItem(KEYS.activeBooking);
  leaveTrip({ keepStatus: true, keepTrail });
  checkActiveBookings(); // another booking may still be going, e.g. one made by phone
}

// Picks up tracking of this user's booking from a previous visit or sign-in.
function resumeActiveBooking() {
  const active = parseActiveBooking(readItem(KEYS.activeBooking));
  // Another tab sent (or saw refused) a cancel for the booking this page follows: so a status 6
  // after it is that cancel, not a no-taxi.
  if (active && state.bookingId != null && active.id === String(state.bookingId)) {
    state.cancelRequested = active.cancelRequested;
  }
  if (!active || tripBusy()) return; // also while a booking is being sent: it must not be overwritten
  // A booking stored by another account stays for that account.
  if (active.userId != null && String(active.userId) !== String(state.session?.userId)) return;
  // The last trip's no-taxi result and its re-estimate (also one still in flight) are not this booking's.
  hideNoTaxi();
  resetQuote();
  state.bookingId = active.id;
  state.cancelRequested = active.cancelRequested; // a cancel sent before a reload, its answer unseen
  setTripLocked(true);
  $('#cancel-btn').classList.remove('hidden');
  showActiveBookings([]);
  closeTripSummary(); // the last trip's summary, car and trail are not this booking's
  startPolling(); // the first answer starts the search timer if no taxi is assigned yet
}

// ---------- the search for a taxi, and a search that found none ----------

// Shows "Temps de cerca: 2:05" under the headline until a taxi is assigned. createdAt: the booking's creation time
// once a poll has read it; until then the timer counts from now.
/** @param {string | null} createdAt @param {{ pageOnly?: boolean }} [options] */
function startSearchTimer(createdAt, { pageOnly = false } = {}) {
  stopSearchTimer();
  state.wait = {
    createdAt: pageOnly ? null : createdAt,
    seenSince: Date.now(),
    pageOnly,
    timer: setInterval(renderSearchTimer, 1000),
  };
  $('#trip-wait').classList.remove('hidden');
  renderSearchTimer();
}

function renderSearchTimer() {
  const seconds = searchSeconds(state.wait.createdAt, state.wait.seenSince, Date.now());
  $('#wait-time').textContent = t('wait.time', { time: formatElapsed(seconds ?? 0) });
  const key = searchHintKey(seconds);
  const hint = t(key);
  if ($('#wait-hint').textContent === hint) return;
  $('#wait-hint').textContent = hint;
  // The headline already says it is searching; only the change to "taking longer" is read out.
  if (key === 'wait.hintLong') announce(hint, false);
}

function stopSearchTimer() {
  if (state.wait.timer) clearInterval(state.wait.timer);
  state.wait.timer = null;
  $('#trip-wait').classList.add('hidden');
  $('#wait-hint').textContent = '';
}

// Follows the polled booking: the timer runs while it searches and stops once a taxi is assigned.
/**
 * @param {Booking} b
 * @param {import('./lib/trip.js').Phase} phase
 * @param {import('./lib/trip.js').Phase | null} previous the phase shown before this answer
 */
function updateSearch(b, phase, previous) {
  if (phase !== PHASE.SEARCHING) return stopSearchTimer();
  // createdAt is when the booking was made, before any card payment: after one, the search
  // starts now.
  if (!state.wait.timer) startSearchTimer(b.createdAt, { pageOnly: previous === PHASE.PAYMENT_PENDING });
  else if (!state.wait.pageOnly && b.createdAt && b.createdAt !== state.wait.createdAt) {
    state.wait.createdAt = b.createdAt;
    renderSearchTimer();
  }
}

// No taxi was found: say so, and get the same trip priced again with the same service chosen, so
// one tap on Torna-ho a provar books it again.
/** @param {Booking} b */
function showNoTaxi(b) {
  const seconds = searchDuration(b.createdAt, b.cancelledAt);
  const detail =
    seconds == null
      ? t('noTaxi.detailNoTime', { id: b.id })
      : t('noTaxi.detail', { id: b.id, time: formatElapsed(seconds) });
  const note = b.amountCharged === 0 ? `${detail} ${t('noTaxi.notCharged')}` : detail;
  $('#no-taxi').textContent = note;
  $('#no-taxi').classList.remove('hidden');
  // Screen readers hear the details with the headline, in the one alert.
  announce(`${$('#booking-status').textContent}. ${note}`, true);
  if (state.retryServiceId != null && state.origin) getEstimate();
}

function hideNoTaxi() {
  state.retryServiceId = null;
  $('#no-taxi').classList.add('hidden');
  $('#no-taxi').textContent = '';
}

// ---------- active bookings (GET /booking/user/{id}/active) ----------
// The API lists every booking of the user that hasn't ended, whatever made it: this page, another tab or
// device, the official app or a phone call. This page tracks one at a time and offers to follow the others.

/** @returns {Promise<Booking[] | null>} the active bookings, or null when the check failed or was replaced */
async function checkActiveBookings() {
  const userId = state.session?.userId;
  if (userId == null) return null;
  const seq = ++state.activeSeq;
  const list = await fetchActiveBookings(userId);
  // Dropped if a newer check started, or the user signed out or changed meanwhile.
  if (!list || seq !== state.activeSeq || String(state.session?.userId) !== String(userId)) return null;
  showActiveBookings(list);
  return list;
}

/** @param {number | string} userId @returns {Promise<Booking[] | null>} null when the request failed */
async function fetchActiveBookings(userId) {
  try {
    const raw = await api.request(`/booking/user/${encodeURIComponent(userId)}/active`);
    return normalizeActiveBookings(raw).filter((b) => String(b.id) !== state.endedId);
  } catch {
    return null; // only an offer: the next check tries again
  }
}

/** Offers to follow the active bookings this page isn't tracking. @param {Booking[]} list */
function showActiveBookings(list) {
  const box = $('#active-bookings');
  box.innerHTML = '';
  const others = state.bookingId ? [] : list;
  box.classList.toggle('hidden', !others.length);
  for (const b of others) {
    const row = document.createElement('div');
    row.className = 'active-booking';
    const text = document.createElement('span');
    const route = `${shortAddress(b.originAddress)} → ${b.hasDestination ? shortAddress(b.destinationAddress) : t('current.noDestination')}`;
    text.textContent = t('active.ongoing', { route, status: statusLabel(b.status) });
    const follow = document.createElement('button');
    follow.type = 'button';
    follow.textContent = t('active.follow');
    follow.addEventListener('click', () => followBooking(b.id));
    row.append(text, follow);
    box.appendChild(row);
  }
}

/** @param {number | string} id */
function followBooking(id) {
  if (tripBusy() || !state.session) return;
  writeJson(KEYS.activeBooking, { id: String(id), userId: state.session.userId });
  resumeActiveBooking();
}

function startActiveChecks() {
  if (state.activeTimer) clearInterval(state.activeTimer);
  state.activeTimer = setInterval(() => {
    if (!document.hidden && !tripBusy()) checkActiveBookings();
  }, ACTIVE_CHECK_MS);
}

function stopActiveChecks() {
  if (state.activeTimer) clearInterval(state.activeTimer);
  state.activeTimer = null;
  state.activeSeq++; // a check still in flight shows nothing
  showActiveBookings([]);
}

// ---------- the tracked trip on screen ----------

/** Puts the tracked booking's points, route and details on screen, also after a reload. @param {Booking} b */
function showBookedTrip(b) {
  const id = String(b.id);
  if (state.shownTripId !== id) {
    state.shownTripId = id;
    placeBookedPoints(b);
    renderCurrentTrip(b);
  }
  // The note was written before a taxi was found, so fold it once one is on the way (it can be reopened).
  const note = /** @type {HTMLDetailsElement | null} */ ($('#current-trip .operator-note'));
  if (note && isTaxiAssigned(b) && state.noteFoldedFor !== id) {
    note.open = false;
    state.noteFoldedFor = id;
  }
}

/** @param {Booking} b */
function placeBookedPoints(b) {
  const origin = b.pickup;
  if (!origin) return; // nothing to place: the form stays as it is
  const destination = b.hasDestination ? b.dropoff : null;
  /** @param {Point | null} p @param {[number, number]} at [lat, lng] */
  const near = (p, [lat, lng]) => p != null && Math.abs(+p.y - lat) < 1e-4 && Math.abs(+p.x - lng) < 1e-4;
  // Booked from this page: the points and route are already there.
  if (near(state.origin, origin) && (!destination || near(state.destination, destination))) return;
  state.restoredTrip = true;
  setPoint('origin', { lat: origin[0], lng: origin[1], address: b.originAddress });
  if (destination) {
    setPoint('destination', { lat: destination[0], lng: destination[1], address: b.destinationAddress });
  } else {
    clearPoint('destination');
    $('[name="destination"]').value = b.hasDestination ? b.destinationAddress || '' : '';
  }
  state.routeLine = destination ? drawRoute(state.map, state.routeLine, b.plannedRoute) : null;
  // Not animated: a zoom animation still running would swallow the user's first drag of the map.
  if (!state.routeLine) state.map.setView(origin, 15, { animate: false });
  setTripLocked(true); // the new markers can't be dragged either
}

/** The booking id, when it was made, the trip, the estimate and the operator's note. @param {Booking} b */
function renderCurrentTrip(b) {
  const box = $('#current-trip');
  box.textContent = '';
  const locale = getLocale();
  /** @param {string} text @param {string} [className] */
  const line = (text, className) => {
    const p = document.createElement('p');
    p.textContent = text;
    if (className) p.className = className;
    box.appendChild(p);
  };
  const made = formatDate(b.createdAt || b.date, locale);
  line(
    [t('current.title', { id: b.id }), made && t('current.bookedAt', { date: made })].filter(Boolean).join(' · '),
    'current-title',
  );
  const destination = b.hasDestination ? b.destinationAddress || '—' : t('current.noDestination');
  line(`${b.originAddress || '—'} → ${destination}`);
  if (b.estimatedPrice) line(t('current.estimate', b.estimatedPrice));
  if (b.operatorNote) {
    const details = document.createElement('details');
    details.className = 'operator-note';
    details.open = !isTaxiAssigned(b);
    const summary = document.createElement('summary');
    summary.textContent = t('current.operatorNote');
    const text = document.createElement('p');
    text.textContent = b.operatorNote; // shown as written: never read as an arrival time
    details.append(summary, text);
    box.appendChild(details);
    if (!details.open) state.noteFoldedFor = String(b.id);
  }
  box.classList.remove('hidden');
}

// ---------- estimate and booking ----------

async function getEstimate() {
  if (!state.origin || tripBusy()) return;
  // A new trip: the last one's trail would get in the way. Not for the re-estimate after a
  // no-taxi, which has no summary and would lose its "Cap taxi" page title.
  if (state.retryServiceId == null) closeTripSummary();
  resetQuote();
  const seq = state.estimateSeq;
  const { origin, destination } = state;
  $('#services').textContent = t('estimate.loading');
  $('#estimate-btn').disabled = true;
  try {
    const raw = await api.request('/booking/data-request', {
      query: buildEstimateQuery(origin, destination, new Date()),
    });
    if (seq !== state.estimateSeq) return; // the points changed while waiting
    const estimate = normalizeEstimate(raw);
    state.services = estimate.services;
    state.quote = { origin, destination };
    // With no destination the estimate was for a trip that ends where it starts: its route and prices
    // mean nothing, so neither is kept nor shown, and the meter sets the price.
    if (destination) {
      state.route = estimate.route;
      state.routeLine = drawRoute(state.map, state.routeLine, estimate.route.wkt);
    }
    renderServices();
    if (state.retryServiceId != null) chooseRetryService(state.retryServiceId);
  } catch (err) {
    if (seq !== state.estimateSeq) return;
    state.retryServiceId = null; // a later Veure preus is an ordinary estimate
    $('#services').textContent = '';
    setError('booking-error', t('estimate.failed', { error: errorText(err) }));
  } finally {
    refreshEstimateButton();
  }
}

function renderServices() {
  const box = $('#services');
  box.innerHTML = '';
  if (!state.services.length) {
    box.textContent = t('estimate.none');
    return;
  }
  const locale = getLocale();
  const noDestination = !state.quote?.destination;
  for (const s of state.services) {
    const el = document.createElement('div');
    el.className = 'service';
    const title = pickText(s.title, locale) || t('service.fallbackTitle', { id: s.id });
    const capacity = t('service.capacity', { people: s.people ?? '?', luggage: s.luggage ?? '?' });
    const distance = state.route.distance ? ` · ${formatDistance(state.route.distance, locale)}` : '';
    const price = noDestination ? t('confirm.meterPrice') : formatPrice(s);
    el.innerHTML =
      `<div>${escapeHtml(title)}</div><div class="price">${escapeHtml(price)}</div>` +
      `<div class="meta">${escapeHtml(capacity + distance)}</div>`;
    el.addEventListener('click', () => selectService(s, el));
    box.appendChild(el);
  }
}

// After a search with no taxi: the same service, newly priced, under a Torna-ho a provar button.
/** @param {string | number} id */
function chooseRetryService(id) {
  const i = state.services.findIndex((s) => String(s.id) === String(id));
  const el = /** @type {HTMLElement | undefined} */ ($('#services').querySelectorAll('.service')[i]);
  state.retryServiceId = null; // once: a later Veure preus is an ordinary estimate
  if (i < 0 || !el) {
    $('#no-taxi').append(' ', t('noTaxi.serviceGone'));
    // Read out with the no-taxi result it extends, as announce() replaces what was there.
    announce(`${$('#booking-status').textContent}. ${$('#no-taxi').textContent}`, true);
    return;
  }
  selectService(state.services[i], el);
  setBookLabel('noTaxi.retry');
}

// The Reserva button's text, kept as its data-i18n key so a language change keeps the label.
/** @param {'trip.book' | 'noTaxi.retry'} key */
function setBookLabel(key) {
  const book = $('#book-btn');
  book.dataset.i18n = key;
  book.textContent = t(key);
}

/** @param {Service} s @param {HTMLElement} el */
function selectService(s, el) {
  if (tripBusy()) return;
  state.selectedService = s;
  document.querySelectorAll('.service').forEach((n) => n.classList.remove('selected'));
  el.classList.add('selected');
  const book = $('#book-btn');
  setBookLabel('trip.book'); // chooseRetryService relabels it for the service tried before
  book.classList.remove('hidden');
  book.disabled = false;
}

// The trip as it was priced, or null, with the reason on screen, when it can't be booked as it is.
// No destination: the passenger tells the driver.
/** @returns {{ origin: Point, destination: Point | null } | null} */
function pricedTrip() {
  const { origin, destination } = state;
  if (!origin || !quoteMatches(state.quote, origin, destination)) {
    resetQuote();
    refreshEstimateButton();
    setError('booking-error', t('booking.addressesChanged'));
    return null;
  }
  if (origin.addressPending || destination?.addressPending) {
    setError('booking-error', t('booking.addressPending'));
    return null;
  }
  return { origin, destination };
}

// ---------- the popup before booking: a last look, short addresses, no destination ----------
// Reserva (and Torna-ho a provar) open it, and only its Confirma sends the booking. The map points never
// change here, only the address texts sent with them. What was typed and the no-destination box are
// kept for the same points, so the popup shows them again, also when retrying after no taxi was found.

/** @returns {HTMLDialogElement} */
const confirmDialog = () => $('#confirm-dialog');

function openConfirm() {
  if (!state.selectedService || tripBusy() || !state.session) return;
  setError('booking-error', '');
  const trip = pricedTrip();
  if (!trip) return;
  const { origin, destination } = trip;
  state.confirm.points = trip;
  $('#confirm-origin').value = labelFor(origin, state.confirm.origin);
  $('#confirm-destination').value = destination ? labelFor(destination, state.confirm.destination) : '';
  // A trip with no destination has nothing else to book, so the box is ticked and stays ticked.
  const none = $('#confirm-no-destination');
  none.checked = !destination || state.confirm.noDestinationTrip === tripKey(origin, destination);
  none.disabled = !destination;
  renderConfirm();
  const dialog = confirmDialog();
  dialog.showModal();
  // The focus goes to Tornar, at the end, which scrolls a popup taller than the screen to its bottom.
  // The top, with the service and price, is what to see first.
  dialog.scrollTop = 0;
}

// The popup's texts that follow the no-destination box and what is typed.
function renderConfirm() {
  const trip = state.confirm.points;
  const service = state.selectedService;
  if (!trip || !service) return;
  const noDestination = $('#confirm-no-destination').checked;
  const summary = confirmSummary({ service, route: state.route, noDestination, locale: getLocale(), t });
  $('#confirm-service').textContent = summary.name;
  $('#confirm-price').textContent = summary.price;
  $('#confirm-facts').textContent = summary.facts;
  for (const kind of /** @type {PointKind[]} */ (['origin', 'destination'])) {
    const point = trip[kind];
    if (!point) continue;
    const input = $(`#confirm-${kind}`);
    input.placeholder = point.address; // a blank label sends the full address
    $(`#confirm-${kind}-point`).textContent = t('confirm.mapPoint', { address: point.address });
    const suggested = cleanLabel(input.value) === suggestFor(point);
    $(`[data-restore="${kind}"]`).classList.toggle('hidden', suggested);
  }
  $('#confirm-destination-box').classList.toggle('hidden', noDestination);
  $('#confirm-none-box').classList.toggle('hidden', !noDestination);
  // Kept as its data-i18n key, like Reserva's label.
  const submit = $('#confirm-submit');
  submit.dataset.i18n = noDestination ? 'confirm.submitNoDestination' : 'confirm.submit';
  submit.textContent = t(submit.dataset.i18n);
}

/** Restaura: back to the suggested label. Its button hides, so the field gets the focus. @param {PointKind} kind */
function restoreLabel(kind) {
  const point = state.confirm.points?.[kind];
  if (!point) return;
  const input = $(`#confirm-${kind}`);
  input.value = suggestFor(point);
  renderConfirm();
  input.focus();
}

/** @param {SubmitEvent} e */
function onConfirmSubmit(e) {
  e.preventDefault();
  const shown = state.confirm.points;
  if (!shown || !confirmDialog().open) return;
  const booked = bookedPoints({
    ...shown,
    originLabel: $('#confirm-origin').value,
    destinationLabel: $('#confirm-destination').value,
    noDestination: $('#confirm-no-destination').checked,
  });
  closeConfirm();
  createBooking(shown, booked);
}

function closeConfirm() {
  const dialog = confirmDialog();
  if (dialog.open) dialog.close();
}

// However the popup closes (Confirma, Tornar, ×, Esc, a click beside it, or new points), what was typed
// and the no-destination box stay for the points it showed.
function keepConfirmChoices() {
  const trip = state.confirm.points;
  if (!trip) return;
  state.confirm.points = null;
  state.confirm.origin = rememberLabel(trip.origin, $('#confirm-origin').value);
  // With no destination there is no label nor choice to keep: the next popup ticks the box again.
  if (!trip.destination) return;
  state.confirm.destination = rememberLabel(trip.destination, $('#confirm-destination').value);
  const none = $('#confirm-no-destination').checked;
  state.confirm.noDestinationTrip = none ? tripKey(trip.origin, trip.destination) : null;
}

// Another account must not see the address texts this one typed.
function forgetConfirmChoices() {
  closeConfirm();
  state.confirm = { points: null, origin: null, destination: null, noDestinationTrip: null };
}

// A press and release on the dimmed page around the popup closes it, as Tornar does. Both are checked,
// so selecting a label's text and letting go outside the popup doesn't close it.
let backdropPressed = false;
/** @param {MouseEvent} e */
function besideConfirm(e) {
  const dialog = confirmDialog();
  if (e.target !== dialog) return false;
  const r = dialog.getBoundingClientRect();
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
}

/**
 * Sends the booking the popup confirmed.
 * @param {{ origin: Point, destination: Point | null }} shown  the points the popup showed
 * @param {{ origin: Point, destination: Point | null }} booked  the same points with the popup's labels,
 *   and no destination when the passenger will tell the driver
 */
async function createBooking(shown, booked) {
  if (!state.selectedService || tripBusy() || !state.session) return;
  setError('booking-error', '');
  const trip = pricedTrip();
  if (!trip) return;
  if (trip.origin !== shown.origin || trip.destination !== shown.destination) {
    return setError('booking-error', t('booking.addressesChanged'));
  }
  const body = buildBookingRequest({
    userId: state.session.userId,
    origin: booked.origin,
    destination: booked.destination,
    service: state.selectedService,
    route: /** @type {RouteInfo} */ (state.route),
    now: new Date(),
  });
  // Lock before sending, so the trip can't change and a second booking can't start meanwhile.
  const serviceId = state.selectedService.id;
  state.bookingInFlight = true;
  closeTripSummary();
  setTripLocked(true);
  renderSteps(-1);
  setBookingStatus(t('booking.sending'));
  const userId = state.session.userId;
  // Signed out, or another session imported, while the request was out.
  const sessionChanged = () => String(state.session?.userId) !== String(userId);
  // A taxi booked elsewhere (by phone, another tab or device) would make this a second one. If the check
  // fails, the booking goes ahead: the check is a safety net, not a gate. Its own request, so a newer
  // periodic check can't turn its answer into "none".
  const active = await fetchActiveBookings(userId);
  if (sessionChanged()) {
    state.bookingInFlight = false;
    return refreshEstimateButton();
  }
  if (active?.length) {
    // Not booked: a no-taxi result on screen stays, with its Torna-ho a provar.
    state.activeSeq++; // this answer is the newest
    showActiveBookings(active);
    state.bookingInFlight = false;
    setBookingStatus('', { silent: true });
    setTripLocked(false, { keepQuote: true });
    $('#book-btn').classList.remove('hidden');
    $('#book-btn').disabled = false;
    return setError('booking-error', t('booking.alreadyActive'));
  }
  hideNoTaxi(); // a new booking goes out: the last one's result no longer applies
  try {
    const res = await api.request('/booking', { method: 'POST', body });
    state.bookingInFlight = false;
    // Resumed on that user's next sign-in if they left meanwhile.
    writeJson(KEYS.activeBooking, { id: String(res.serviceId), userId });
    if (sessionChanged()) return refreshEstimateButton();
    state.bookingId = res.serviceId;
    state.retryServiceId = serviceId; // chosen again if no taxi is found
    // With no destination, the prices and route were for a point the driver won't be given: not shown.
    // Torna-ho a provar prices the trip again.
    if (!booked.destination) resetQuote();
    setTripLocked(true);
    setBookingStatus(t('booking.created', { id: res.serviceId }));
    if (res.payment3ds2 && res.url3ds2) showPaymentLink(res.url3ds2);
    else startSearchTimer(null); // with a payment to confirm, the first poll starts it once paid
    startPolling(); // also after 3DS2, so a failed or abandoned payment (status 55) frees the form
    $('#cancel-btn').classList.remove('hidden');
  } catch (err) {
    state.bookingInFlight = false;
    if (sessionChanged()) return refreshEstimateButton();
    setBookingStatus('', { silent: true });
    setTripLocked(false, { keepQuote: true });
    setBookLabel('trip.book'); // the no-taxi result it retried is gone
    $('#book-btn').classList.remove('hidden');
    $('#book-btn').disabled = false;
    const data = /** @type {any} */ (err).data;
    const detail = data == null ? '' : typeof data === 'string' ? data : JSON.stringify(data);
    const error = `${errorText(err)}${detail ? ` · ${detail.slice(0, 400)}` : ''}`;
    setError('booking-error', t('booking.createFailed', { error }));
  }
}

// Shows one reading of the live booking: headline, steps and the taxi on the map.
/** @param {import('./lib/model.js').Booking} b */
function applyBooking(b) {
  showBookedTrip(b);
  const previous = state.phase;
  const { phase, text, urgent } = tripStatus(b, previous);
  // Our own cancel normally ends the trip itself; this catches one whose answer was lost, which
  // would otherwise look like no taxi was found (headline, page title and alert).
  const ownCancel = phase === PHASE.NO_TAXI && state.cancelRequested;
  const shown = ownCancel ? PHASE.CANCELLED : phase;
  const alert = alertFor(previous, shown);
  state.phase = phase;
  setBookingStatus(ownCancel ? t('booking.cancelled') : text, { urgent });
  renderSteps(phaseStep(phase));
  setTitlePhase(shown);
  if (alert) sendAlert(alert);
  showVehicle(b, phase); // also draws the taxi and its trail
  updateSearch(b, phase, previous);
  if (phase === PHASE.FINISHED) {
    showTripSummary(b);
    endTrip({ keepTrail: true });
  } else if (isFinalStatus(b.status)) {
    const retryServiceId = state.retryServiceId;
    endTrip();
    if (phase === PHASE.NO_TAXI && !ownCancel) {
      state.retryServiceId = retryServiceId;
      showNoTaxi(b);
    }
  }
}

// How fresh the shown status is. Hidden while polls work; after an error the last good status
// stays and this line says how old it is, counting up every second until a poll works again.
/** @param {string | ((now: number) => string)} text */
function showFreshness(text) {
  if (state.freshnessTimer) clearInterval(state.freshnessTimer);
  state.freshnessTimer = null;
  const el = $('#booking-freshness');
  const write = () => {
    el.textContent = typeof text === 'function' ? text(Date.now()) : text;
  };
  write();
  el.classList.toggle('hidden', !text);
  if (typeof text === 'function') state.freshnessTimer = setInterval(write, 1000);
}

function startPolling() {
  stopPolling();
  const id = state.bookingId;
  if (!id) return;
  const poller = createPoller({
    fetch: async () => normalizeBooking(await api.request(`/booking/${encodeURIComponent(id)}`)),
    onResult: (b) => {
      if (state.bookingId !== id) return; // the trip ended or changed while waiting
      showFreshness('');
      applyBooking(b);
    },
    onError: (err, { lastSuccessAt }) => {
      if (state.bookingId !== id) return;
      const status = /** @type {any} */ (err).status;
      if (status === 403 || status === 404) {
        // This account can't read the booking, so it can't track or cancel it either.
        setBookingStatus(t('booking.notFound'));
        renderSteps(-1);
        setTitlePhase(null);
        endTrip();
        return;
      }
      if (lastSuccessAt == null) showFreshness(t('booking.statusFailed', { error: errorText(err) }));
      else showFreshness((now) => t('booking.updatedAgo', { age: ageText(now - lastSuccessAt) }));
    },
  });
  state.poller = poller;
  poller.start();
}

// Phases in which the taxi is driving to the pickup: the map follows it and the distance is shown.
/** @type {readonly import('./lib/trip.js').Phase[]} */
const APPROACH_PHASES = [PHASE.LOCATING, PHASE.APPROACHING, PHASE.ARRIVING];
const approaching = () => APPROACH_PHASES.includes(/** @type {any} */ (state.phase));

// The car card (plate, make, when it was assigned), the taxi on the map, its distance to the pickup
// and how old its position is. null hides them all.
/** @param {import('./lib/model.js').Booking | null} b @param {import('./lib/trip.js').Phase | null} [phase] */
function showVehicle(b, phase = null) {
  const card = $('#vehicle-card');
  const line = $('#approach-status');
  const step = phase ? phaseStep(phase) : -1;
  // From assignment until the trip ends. Afterwards the headline keeps the car.
  const assigned = Boolean(b?.plate) && step >= 1 && step <= 3;
  card.classList.toggle('hidden', !assigned);
  card.classList.toggle('at-door', phase === PHASE.AT_DOOR);
  if (!b) {
    line.classList.add('hidden');
    state.centerBtn?.classList.add('hidden');
    if (state.ageTimer) clearInterval(state.ageTimer);
    state.ageTimer = null;
    return;
  }
  const locale = getLocale();
  if (assigned) {
    $('#vehicle-plate').textContent = formatPlate(b.plate);
    $('#vehicle-make').textContent = b.vehicleMake || '';
    $('#vehicle-assigned').textContent = assignmentText(b.createdAt, b.assignedAt, { locale });
  }
  state.pickup = b.pickup;
  const now = Date.now();
  const trail = cleanTrail(parseLineString(b.tracking));
  state.positionSeen = notePosition(state.positionSeen, trail, now);
  state.tracking = drawTracking(state.map, state.tracking, b.tracking, { pickup: b.pickup, fit: approaching() });
  setTaxiStale(state.tracking, isPositionStale(state.positionSeen, now));
  state.centerBtn?.classList.toggle('hidden', !state.tracking.car);
  // Until the taxi has a position the headline says it's being located; the distance only matters
  // until it's at the door, and once it's arriving the headline says so.
  state.approachDistance = phase === PHASE.APPROACHING ? approachText(trail, b.pickup, locale) : '';
  writeApproachLine(now);
  // Polls back off when they fail, and the position keeps getting older meanwhile.
  if (!state.ageTimer) state.ageTimer = setInterval(refreshPositionAge, 5000);
}

// The line under the car card: distance to the pickup and the age of the position, while approaching.
/** @param {number} now */
function writeApproachLine(now) {
  const line = $('#approach-status');
  const shown = state.phase === PHASE.APPROACHING || state.phase === PHASE.ARRIVING;
  line.textContent = shown
    ? [state.approachDistance, positionAgeText(state.positionSeen, now)].filter(Boolean).join(' · ')
    : '';
  line.classList.toggle('hidden', !line.textContent);
}

// Between polls, and while they fail, the taxi on screen is the last one seen: age it and dim it.
function refreshPositionAge() {
  const now = Date.now();
  setTaxiStale(state.tracking, isPositionStale(state.positionSeen, now));
  writeApproachLine(now);
}

function stopPolling() {
  state.poller?.stop();
  state.poller = null;
  showFreshness('');
}

// A tab coming back, a page restored from the back/forward cache or a network that returns may
// have missed changes: ask at once instead of waiting for the next poll.
function pollIfVisible() {
  if (document.visibilityState === 'visible') state.poller?.pollNow();
}

async function cancelBooking() {
  if (!state.bookingId || state.cancelling) return;
  if (!confirm(t('booking.confirmCancel'))) return;
  const id = String(state.bookingId);
  // Signed out or switched account while the request was out. (A booking made here holds the id
  // as the API returned it, a resumed one as a string, so they are compared as strings.)
  const movedOn = () => String(state.bookingId) !== id;
  // No polls while the cancel is out: one answering meanwhile would show the cancellation as
  // "no taxi", then this one again.
  state.cancelling = true;
  stopPolling();
  // Also kept after the PUT, in case its answer is lost, and stored, in case the page reloads meanwhile.
  state.cancelRequested = true;
  const stored = parseActiveBooking(readItem(KEYS.activeBooking));
  if (stored && stored.id === id) writeJson(KEYS.activeBooking, { ...stored, cancelRequested: true });
  try {
    await api.request(`/booking/${encodeURIComponent(id)}/cancel`, {
      method: 'PUT',
      body: {},
      query: { clientId: CLIENT_ID },
    });
    if (movedOn()) {
      // Forget the booking, and leave the screen to whoever is using it now.
      if (parseActiveBooking(readItem(KEYS.activeBooking))?.id === id) removeItem(KEYS.activeBooking);
      return;
    }
    endTrip();
    renderSteps(-1);
    setTitlePhase(null);
    setBookingStatus(t('booking.cancelled'), { urgent: true });
  } catch (err) {
    if (movedOn()) return;
    setError('booking-error', t('booking.cancelFailed', { error: errorText(err) }));
    // The server answered with a refusal (4xx), so the booking is still live and a later status 6
    // is a real no-taxi. With no answer at all, or a server error, the cancel may have gone
    // through, so the flag stays.
    const status = /** @type {any} */ (err).status;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      state.cancelRequested = false;
      const kept = parseActiveBooking(readItem(KEYS.activeBooking));
      if (kept?.id === id) writeJson(KEYS.activeBooking, { ...kept, cancelRequested: false });
    }
    // Still booked: follow it again from a fresh poll, so what changed meanwhile is shown.
    state.cancelling = false;
    startPolling();
  } finally {
    state.cancelling = false;
  }
}

// ---------- alerts (opt-in: only the Avisos button turns them on, and only its press asks the browser) ----------

const notificationsSupported = () => typeof Notification !== 'undefined';

function currentAlertsState() {
  const supported = notificationsSupported();
  return alertsState({
    supported,
    permission: supported ? Notification.permission : null,
    wanted: readItem(KEYS.alerts) === 'on',
  });
}

function renderAlertsButton() {
  const btn = $('#alerts-btn');
  const alerts = currentAlertsState();
  btn.classList.toggle('hidden', !state.session || alerts === 'unsupported');
  btn.setAttribute('aria-pressed', String(alerts === 'on'));
  btn.title = t(`alerts.${alerts}Title`);
}

async function toggleAlerts() {
  if (!notificationsSupported()) return;
  if (currentAlertsState() === 'on') {
    writeItem(KEYS.alerts, 'off');
    return renderAlertsButton();
  }
  // The passenger pressed the button: this is the only place the permission prompt can appear.
  let permission = Notification.permission;
  if (permission === 'default') {
    try {
      permission = await Notification.requestPermission();
    } catch {
      permission = Notification.permission;
    }
  }
  writeItem(KEYS.alerts, permission === 'granted' ? 'on' : 'off');
  if (permission === 'granted') registerAlertsWorker();
  renderAlertsButton();
  // Blocked in the browser: say so where it can be seen and heard, not only in the tooltip.
  showAlertsNote(permission === 'denied' ? t('alerts.blockedTitle') : '');
}

/** @type {ReturnType<typeof setTimeout> | undefined} */
let alertsNoteTimer;
/** A short note under the top bar, only ever in answer to a press of Avisos. @param {string} text */
function showAlertsNote(text) {
  const note = $('#alerts-note');
  clearTimeout(alertsNoteTimer);
  // Emptied first and written a frame later, so a second press is announced again.
  note.textContent = '';
  if (!text) return;
  requestAnimationFrame(() => (note.textContent = text));
  alertsNoteTimer = setTimeout(() => showAlertsNote(''), 10000);
}

/** Tells the passenger about a moment that matters, if they turned alerts on. @param {import('./lib/alerts.js').AlertKind} kind */
function sendAlert(kind) {
  if (currentAlertsState() !== 'on') return;
  // A visible page already shows and announces the new status; a short buzz is enough there.
  if (document.visibilityState === 'visible') {
    navigator.vibrate?.(200);
    return;
  }
  // One notification for the trip: each alert replaces the last, and still buzzes (renotify).
  showNotification(t(`alert.${kind}`), { tag: 'gw-trip', renotify: true, icon: 'logo.svg', lang: getLocale() });
}

// Android browsers show notifications only from a service worker: `new Notification()` throws there.
// The worker (sw.js) is registered only once the passenger has turned Avisos on, never before.
function registerAlertsWorker() {
  navigator.serviceWorker?.register('sw.js').catch(() => {});
}

/**
 * Through the service worker when it is active, else the page's own notification (desktop browsers).
 * If neither works, the page title still follows the trip.
 * @param {string} title
 * @param {NotificationOptions & { renotify?: boolean }} options
 */
async function showNotification(title, options) {
  try {
    const workers = navigator.serviceWorker;
    if (workers && (await workers.getRegistration())) {
      // Just after the Avisos press the worker may still be installing: wait for it a little.
      const registration = await Promise.race([workers.ready, new Promise((r) => setTimeout(r, 3000))]);
      if (registration) return await registration.showNotification(title, options);
    }
  } catch {
    // Falls back to the page's own notification below.
  }
  try {
    new Notification(title, options);
  } catch {
    // Not allowed outside a service worker here.
  }
}

/** The tab title follows the trip, so it can be read from another tab. @param {string | null} phase */
function setTitlePhase(phase) {
  document.title = phase ? pageTitle(phase, t) : DEFAULT_TITLE;
}

// ---------- trip summary, when a trip finishes ----------

/** @param {import('./lib/model.js').Booking} b a finished booking */
function showTripSummary(b) {
  const box = $('#trip-summary');
  const s = tripSummary(b, getLocale(), t, paymentLabel);
  box.querySelector('.summary-price').textContent = s.price;
  box.querySelector('.summary-estimate').textContent = s.estimate;
  const facts = box.querySelector('.summary-facts');
  facts.innerHTML = '';
  for (const text of [s.payment, s.distance, s.duration, t('summary.booking', { id: s.id })]) {
    if (!text) continue;
    const li = document.createElement('li');
    li.textContent = text;
    facts.appendChild(li);
  }
  state.summaryBookingId = s.id;
  box.classList.remove('hidden');
}

// Hides the summary and the finished trip's trail.
// Also clears the title a trip that ended without a summary (no taxi, not found) left behind.
function closeTripSummary() {
  setTitlePhase(null);
  if (state.summaryBookingId == null) return;
  state.summaryBookingId = null;
  $('#trip-summary').classList.add('hidden');
  state.tracking = clearTracking(state.tracking);
}

// Tanca: hiding the summary would drop the keyboard focus on the page, so it goes to the next step.
function onSummaryClose() {
  closeTripSummary();
  const next = $('#estimate-btn').disabled ? $('[name="origin"]') : $('#estimate-btn');
  next.focus();
}

async function openSummaryInHistory() {
  const id = state.summaryBookingId;
  if (id == null) return;
  showHistory();
  $('#history-back-btn').focus(); // the pressed button is now hidden with the booking screen
  await loadBookingDetail(id);
}

// ---------- history (taxi bookings: GET /booking-rent/user/{id}, details: GET /booking/{id}) ----------

async function loadHistory() {
  if (!state.session) return;
  const list = $('#history-list');
  list.textContent = t('history.loading');
  try {
    const raw = await api.request(`/booking-rent/user/${encodeURIComponent(state.session.userId)}`, {
      query: { size: 50 },
    });
    const bookings = normalizeHistory(raw);
    if (!bookings.length) {
      list.textContent = t('history.empty');
      return;
    }
    const locale = getLocale();
    list.innerHTML = '';
    for (const b of bookings) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'history-row';
      const tone = statusTone(b.status);
      row.innerHTML =
        `<span class="when">${escapeHtml(formatDate(b.date, locale))}</span>` +
        `<span class="route">${escapeHtml(shortAddress(b.originAddress))}${b.destinationAddress ? ` → ${escapeHtml(shortAddress(b.destinationAddress))}` : ''}</span>` +
        `<span class="status${tone ? ` status-${tone}` : ''}">${escapeHtml(statusLabel(b.status))}</span>`;
      row.addEventListener('click', () => loadBookingDetail(b.id));
      list.appendChild(row);
    }
  } catch (err) {
    list.textContent = t('history.failed', { error: errorText(err) });
  }
}

/** @param {string | number} id */
async function loadBookingDetail(id) {
  const box = $('#history-detail');
  state.tripMap?.remove();
  state.tripMap = null;
  box.textContent = t('history.loading');
  try {
    const b = normalizeBooking(await api.request(`/booking/${encodeURIComponent(id)}`));
    const locale = getLocale();
    /** @type {[string, unknown][]} label key, value */
    const rows = [
      ['detail.id', b.id],
      ['detail.date', formatDate(b.date, locale)],
      ['detail.status', statusLabel(b.status)],
      ['detail.service', pickText(b.serviceName, locale)],
      ['detail.origin', b.originAddress],
      ['detail.destination', b.destinationAddress],
      [
        'detail.estimatedPrice',
        b.estimatedPrice ? formatEuroRange(b.estimatedPrice.min, b.estimatedPrice.max, locale) : '',
      ],
      ['detail.finalPrice', formatEuros(b.finalPrice, locale)],
      ['detail.estimatedDistance', b.estimatedDistance ? formatDistance(b.estimatedDistance, locale) : ''],
      ['detail.estimatedDuration', formatDuration(b.estimatedDuration) || b.estimatedDuration || ''],
      ['detail.realDistance', b.realDistance != null ? formatDistance(b.realDistance, locale) : ''],
      ['detail.realDuration', formatDuration(b.realDuration) || b.realDuration || ''],
      ['detail.vehicle', b.vehicle],
      ['detail.payment', paymentLabel(b.paymentMethod)],
      ['detail.assigned', formatDate(b.assignedAt, locale)],
      ['detail.finished', formatDate(b.finishedAt, locale)],
      ['detail.cancelled', formatDate(b.cancelledAt, locale)],
      ['detail.operatorNote', b.operatorNote || ''],
    ];
    const shown = rows.filter(([, v]) => v !== '' && v != null);
    // Without GPS or a planned route there is nothing to draw, so the detail ends at the list.
    const lines = tripLines(b);
    const legendKey = tripLegendKey(lines);
    box.innerHTML =
      `<dl class="details">${shown.map(([k, v]) => `<dt>${escapeHtml(t(k))}</dt><dd>${escapeHtml(v)}</dd>`).join('')}</dl>` +
      (legendKey
        ? `<p class="hint trip-legend">${escapeHtml(t(legendKey))}</p><div id="trip-map" class="trip-map"></div>`
        : '');
    if (legendKey) state.tripMap = drawTripMap($('#trip-map'), lines);
  } catch (err) {
    box.textContent = t('history.detailFailed', { error: errorText(err) });
  }
}

// ---------- token export and import ----------
// The token is the session's bearer token. Export only the fields needed to sign in again (no personal data).

function showTokenView() {
  showView('token');
  $('#token-export').classList.toggle('hidden', !state.session);
  $('#token-devices').classList.toggle('hidden', !state.session?.refresh_token);
  $('#token-status').textContent = '';
  setError('token-error', '');
  hideRevealedToken();
}

function hideRevealedToken() {
  $('#token-output').value = '';
  $('#token-export-box').classList.add('hidden');
}

function closeTokenView() {
  hideRevealedToken();
  $('#token-input').value = '';
  if (state.session) backToBooking();
  else showLogin();
}

function revealToken() {
  if (!state.session) return;
  const out = $('#token-output');
  out.value = JSON.stringify(exportableSession(state.session), null, 2);
  $('#token-export-box').classList.remove('hidden');
  // Grow the box to show the whole token (readonly, so no manual resize).
  out.style.height = 'auto';
  out.style.height = `${out.scrollHeight + 4}px`;
  $('#token-status').textContent = '';
}

async function copyToken() {
  try {
    await navigator.clipboard.writeText($('#token-output').value);
    $('#token-status').textContent = t('token.copied');
  } catch {
    $('#token-status').textContent = t('token.copyFailed');
  }
}

// Refreshing the tokens makes the API revoke the old ones, so any other browser holding a copy of
// this session is signed out; this one keeps the new tokens.
async function signOutOtherDevices() {
  if (!state.session?.refresh_token) return;
  const btn = $('#token-rotate-btn');
  btn.disabled = true;
  setError('token-error', '');
  $('#token-status').textContent = '';
  hideRevealedToken(); // a token shown before is no longer valid
  try {
    await api.refreshTokens();
    if (state.session) $('#token-status').textContent = t('token.rotated');
  } catch (err) {
    if (state.session) setError('token-error', t('token.rotateFailed', { error: errorText(err) }));
  } finally {
    btn.disabled = false;
  }
}

async function importToken() {
  setError('token-error', '');
  $('#token-status').textContent = '';
  let parsed;
  try {
    parsed = JSON.parse($('#token-input').value.trim());
  } catch {
    return setError('token-error', t('token.invalidJson'));
  }
  if (!parsed || typeof parsed.access_token !== 'string' || !parsed.access_token || parsed.userId == null) {
    return setError('token-error', t('token.missingFields'));
  }
  /** @type {Session} */
  const session = { ...exportableSession(parsed), token_type: parsed.token_type || 'bearer' };
  stopActiveChecks(); // the previous account's offers must not stay on screen
  forgetConfirmChoices(); // nor the address texts it typed
  state.session = session;
  writeJson(KEYS.session, session);
  renderGreeting(); // nor its name, while this account's profile loads
  leaveTrip(); // the previous account's booking must not keep polling
  $('#token-input').value = '';
  try {
    storeProfile(session.userId, await api.request(`/users/${encodeURIComponent(session.userId)}`));
  } catch {
    // not needed for booking
  }
  // The server refused the token: the login is back. (A refresh replaces the session object, same user.)
  if (String(state.session?.userId) !== String(session.userId)) return;
  enterBooking();
}

// ---------- language ----------

// Texts come from lib/strings.js. A language without its own texts shows the Catalan ones.
/** @param {string} code */
function setLocale(code) {
  setI18nLocale(code);
  document.documentElement.lang = code;
  $('#lang-select').value = code;
  translatePage(document);
  renderCountries();
  renderVersion();
  if (state.services.length) renderServices();
  renderAlertsButton(); // translatePage reset its title
  if (state.session) renderGreeting();
}

// The SMS login's country list, named in the current language. The country chosen stays chosen.
// The common countries are there at once. The others follow when their calling codes have loaded, and
// until then a line under the common ones says they are loading, or that they could not be.
function renderCountries() {
  const select = /** @type {HTMLSelectElement} */ ($('#login-sms select[name="prefix"]'));
  const chosen = select.selectedOptions[0]?.dataset.iso;
  const { frequent, others } = countryList(getLocale(), countries.codes);
  const option = (/** @type {import('./lib/countries.js').Country} */ c) => {
    const o = new Option(c.label, c.prefix);
    o.dataset.iso = c.iso;
    return o;
  };
  /** @type {HTMLElement[]} */
  let rest = others.map(option);
  if (!countries.codes && (countries.loading || countries.failed)) {
    const note = new Option(t(countries.failed ? 'login.countriesFailed' : 'login.countriesLoading'), '');
    note.disabled = true;
    rest = [note];
  }
  select.replaceChildren(...frequent.map(option), ...(rest.length ? [document.createElement('hr')] : []), ...rest);
  const again = [...select.options].find((o) => o.dataset.iso === chosen);
  (again ?? select.options[0]).selected = true;
}

// Every country's calling code, fetched once, and only while the login is on screen.
const countries = {
  /** @type {Record<string, string> | null} */
  codes: null,
  /** @type {AbortController | null} the fetch under way */
  loading: null,
  failed: false,
};

// Called when the login shows. After a failure, the next time the login shows tries again.
async function loadCountries() {
  if (countries.codes || countries.loading) return;
  const load = new AbortController();
  countries.loading = load;
  countries.failed = false;
  renderCountries();
  /** @type {Record<string, string> | null} */
  let codes = null;
  try {
    // Given up after 20 seconds, so a stalled connection ends as a failure instead of loading forever
    const signal = AbortSignal.any([load.signal, AbortSignal.timeout(20_000)]);
    const res = await fetch(METADATA_URL, { integrity: METADATA_INTEGRITY, signal, referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    codes = callingCodes(await res.json());
  } catch {
    // Stopped, offline, or not the file expected: the common countries stay
  }
  if (countries.loading !== load) return; // stopped: the user signed in meanwhile
  countries.loading = null;
  countries.codes = codes;
  countries.failed = !codes;
  renderCountries();
}

// Called on signing in: the list is not needed any more, so a download under way is dropped.
function stopLoadingCountries() {
  countries.loading?.abort();
  countries.loading = null;
}

// The commit this copy comes from, linked on GitHub. 'dev' when it is not known.
/** @type {number | null} the PR a raw.githack preview's commit belongs to, once GitHub has said */
let previewPr = null;
function renderVersion() {
  const link = /** @type {HTMLAnchorElement} */ ($('#app-version'));
  const version = appVersion(window.GW_VERSION, location.href, previewPr);
  link.textContent = version?.label ?? 'dev';
  link.title = t('top.version', { version: version?.sha ?? 'dev' });
  if (version) link.href = version.url;
  else link.removeAttribute('href');
}

// A PR preview has no version.js: ask GitHub which PR its commit belongs to. Without an answer the label
// stays the plain commit.
async function findPreviewPr() {
  const version = appVersion(window.GW_VERSION, location.href);
  if (!version?.preview) return;
  try {
    const r = await fetch(commitPullsUrl(version.repo, version.sha), {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!r.ok) return;
    previewPr = prOfCommit(await r.json(), version.sha);
    if (previewPr) renderVersion();
  } catch {
    // offline or rate limited
  }
}

// ---------- wiring ----------

function init() {
  const langSelect = $('#lang-select');
  /** @type {string[]} */
  const supported = [...langSelect.options].map((o) => o.value);
  // Saved choice, then config.js, then Catalan.
  setLocale(resolveLocale(supported, readItem(KEYS.locale), CFG.locale, 'ca'));
  langSelect.addEventListener('change', () => {
    writeItem(KEYS.locale, langSelect.value);
    setLocale(langSelect.value);
  });
  void findPreviewPr();

  document.querySelectorAll('.tab').forEach((btn) =>
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b === btn));
      const tab = /** @type {HTMLElement} */ (btn).dataset.tab;
      $('#login-sms').classList.toggle('hidden', tab !== 'sms');
      $('#login-password').classList.toggle('hidden', tab !== 'password');
      setError('login-error', '');
    }),
  );
  $('#login-sms').addEventListener('submit', onSmsSend);
  $('#verify-sms-btn').addEventListener('click', onSmsVerify);
  $('#login-password').addEventListener('submit', onPasswordLogin);
  $('#logout-btn').addEventListener('click', logout);
  $('#history-btn').addEventListener('click', showHistory);
  $('#history-back-btn').addEventListener('click', backToBooking);
  $('#token-btn').addEventListener('click', showTokenView);
  $('#login-import-btn').addEventListener('click', showTokenView);
  $('#token-back-btn').addEventListener('click', closeTokenView);
  $('#token-reveal-btn').addEventListener('click', revealToken);
  $('#token-copy-btn').addEventListener('click', copyToken);
  $('#token-hide-btn').addEventListener('click', hideRevealedToken);
  $('#token-import-btn').addEventListener('click', importToken);
  $('#token-rotate-btn').addEventListener('click', signOutOtherDevices);

  // The form has no submit button: typing, Enter and the Cerca buttons each search one field.
  $('#address-form').addEventListener('submit', (/** @type {Event} */ e) => e.preventDefault());
  for (const kind of /** @type {PointKind[]} */ (['origin', 'destination'])) {
    const input = $(`[name="${kind}"]`);
    input.addEventListener('input', () => onAddressInput(kind));
    input.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => onAddressKey(e, kind));
    $(`[data-search="${kind}"]`).addEventListener('click', () => searchField(kind));
  }
  document.querySelectorAll('[data-pick]').forEach((btn) => {
    const kind = /** @type {PointKind} */ (/** @type {HTMLElement} */ (btn).dataset.pick);
    btn.addEventListener('click', () => setPickMode(state.pickMode === kind ? null : kind));
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.pickMode) setPickMode(null);
  });
  $('#locate-btn').addEventListener('click', useMyLocation);
  $('#estimate-btn').addEventListener('click', getEstimate);
  $('#book-btn').addEventListener('click', openConfirm);
  const dialog = confirmDialog();
  $('#confirm-form').addEventListener('submit', onConfirmSubmit);
  $('#confirm-back').addEventListener('click', closeConfirm);
  $('#confirm-close').addEventListener('click', closeConfirm);
  dialog.addEventListener('close', keepConfirmChoices);
  dialog.addEventListener('pointerdown', (/** @type {PointerEvent} */ e) => (backdropPressed = besideConfirm(e)));
  dialog.addEventListener('click', (/** @type {MouseEvent} */ e) => {
    if (backdropPressed && besideConfirm(e)) closeConfirm();
    backdropPressed = false;
  });
  $('#confirm-no-destination').addEventListener('change', renderConfirm);
  // Enter in a field or on the box doesn't book: only Confirma does. Browsers send a form on Enter there,
  // even on a checkbox, without ticking it. In a label, Enter closes the phone keyboard instead.
  $('#confirm-form').addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
    const field = /** @type {HTMLInputElement} */ (e.target);
    if (e.key !== 'Enter' || field.tagName !== 'INPUT') return;
    e.preventDefault();
    if (field.type === 'text') field.blur();
  });
  for (const kind of /** @type {PointKind[]} */ (['origin', 'destination'])) {
    $(`#confirm-${kind}`).addEventListener('input', renderConfirm);
    $(`[data-restore="${kind}"]`).addEventListener('click', () => restoreLabel(kind));
  }
  $('#cancel-btn').addEventListener('click', cancelBooking);
  document.addEventListener('visibilitychange', pollIfVisible);
  window.addEventListener('pageshow', (e) => e.persisted && pollIfVisible());
  window.addEventListener('online', pollIfVisible);
  $('#alerts-btn').addEventListener('click', toggleAlerts);
  // Turned on in an earlier visit: the worker that shows the alerts on Android is set up again.
  if (currentAlertsState() === 'on') registerAlertsWorker();
  $('#summary-close-btn').addEventListener('click', onSummaryClose);
  $('#summary-history-btn').addEventListener('click', openSummaryInHistory);
  // A permission changed in the browser settings shows on the button when the passenger comes back.
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && renderAlertsButton());

  // Coming back to the tab: a booking may have been made by phone or elsewhere meanwhile.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.session && !tripBusy()) checkActiveBookings();
  });
  // Another tab of this site booked or followed a taxi: follow it here too.
  window.addEventListener('storage', (e) => {
    if (e.key === KEYS.activeBooking && e.newValue && state.session) resumeActiveBooking();
  });

  const saved = readJson(KEYS.session);
  if (saved?.access_token) {
    state.session = saved;
    enterBooking();
    loadMissingProfile();
  } else {
    showLogin();
  }
}

init();
