// Green Wheel: static web frontend that calls the Taxi Ecològic REST API directly from the browser.
// No backend of our own. Configuration lives in config.js.
import {
  escapeHtml,
  exportableSession,
  formatDate,
  formatDistance,
  formatPrice,
  CITY_BOX,
  hasPlannedRoute,
  METRO_BOX,
  mergeSearchHits,
  nominatimSearchUrl,
  parseActiveBooking,
  parseLineString,
  quoteMatches,
  resolveLocale,
  shortAddress,
} from './lib/format.js';

const CFG = window.GW_CONFIG || {};
const API = (CFG.apiUrl || 'https://booking.taxiecologic.com/api').replace(/\/$/, '');
const CLIENT_ID = CFG.clientId || 'app';
const CLIENT_SECRET = CFG.clientSecret || '';
let LOCALE = 'ca'; // set by setLocale() in init(), from the picker or config.js
const SESSION_KEY = 'gw-session';
const LOCALE_KEY = 'gw-locale';
const STATUS_LABELS = {
  0: 'Pendent',
  0.5: 'Pagament pendent',
  1: 'Integrat',
  1.25: 'Acceptada',
  1.5: 'Cercant taxi',
  1.75: 'Esperant importació',
  2: 'En camí',
  3: 'Taxi a la porta',
  4: 'Passatger a bord',
  5: 'Finalitzat',
  6: 'Cancel·lat',
  55: 'Pagament cancel·lat',
};

const state = {
  session: null, // { access_token, refresh_token, token_type, userId, user }
  origin: null, // { x: lng, y: lat, address }
  destination: null,
  pickMode: null, // 'origin' | 'destination' | null
  services: [],
  info: {},
  selectedService: null,
  bookingId: null,
  pollTimer: null,
  smsIdentity: null,
  map: null,
  markers: {},
  routeLine: null,
  quote: null, // { origin, destination }: the points the shown prices were asked for
  estimateSeq: 0, // bumped whenever the quote is reset, so a late estimate is dropped
  searchSeq: { origin: 0, destination: 0 }, // same idea for address searches
  pickSeq: { origin: 0, destination: 0 }, // and for map clicks and geolocation waiting on an address
  bookingInFlight: false, // POST /booking sent, no answer yet
  searchTimers: {},
};

// True while a booking is being sent or is active: the trip can't be changed then.
const tripBusy = () => Boolean(state.bookingId || state.bookingInFlight);

const DEFAULT_HINT = 'Tria origen i destinació: escriu una adreça, fes clic al mapa o fes servir la teva ubicació.';

const $ = (sel) => document.querySelector(sel);

// ---------- storage (per-browser convenience only) ----------

function readLocale() {
  try {
    return localStorage.getItem(LOCALE_KEY);
  } catch {
    return null;
  }
}
function saveLocale(code) {
  try {
    localStorage.setItem(LOCALE_KEY, code);
  } catch {
    // Storage unavailable: the choice lasts until the page is reloaded.
  }
}

function loadSession() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
  } catch {
    return null;
  }
}
function saveSession(s) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  } catch {
    /* private mode */
  }
}
function clearSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    /* ignore */
  }
}

// ---------- OAuth (mirrors the official app: OauthService in the APK bundle) ----------

function requireSecret() {
  if (!CLIENT_SECRET) throw new Error('falta clientSecret a public/config.js');
}

function randomUid() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Step 1 of phone login: asks the backend to send an SMS code.
// securityHash = base64(secret + timestamp + uid), as in the official app.
async function sendSmsCode(prefix, phone) {
  requireSecret();
  const timestamp = Date.now().toString();
  const uid = randomUid();
  const securityHash = btoa(CLIENT_SECRET + timestamp + uid);
  const res = await fetch(`${API}/oauth/deviceNumber?clientId=${CLIENT_ID}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hash: '', prefix, deviceNumber: phone, locale: LOCALE, securityHash, timestamp, uid }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

// Password grant (email + password, or phone@code) and refresh_token grant.
async function requestToken(fields) {
  requireSecret();
  const form = new URLSearchParams({ client_id: CLIENT_ID, ...fields });
  const res = await fetch(`${API}/oauth/token?client_id=${CLIENT_ID}`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${btoa(`${CLIENT_ID}:${CLIENT_SECRET}`)}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error_description || data.error || `HTTP ${res.status}`);
  return data;
}

async function refreshTokens() {
  const tokens = await requestToken({ grant_type: 'refresh_token', refresh_token: state.session.refresh_token });
  state.session = { ...state.session, ...pickTokens(tokens) };
  saveSession(state.session);
}

function pickTokens(t) {
  return {
    access_token: t.access_token,
    refresh_token: t.refresh_token,
    token_type: t.token_type || 'Bearer',
    userId: t.userId,
  };
}

// ---------- taxi API ----------

async function apiFetch(path, { method = 'GET', body, query } = {}, retry = true) {
  const url = new URL(API + path);
  if (query) for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  const headers = {};
  if (state.session) headers.Authorization = `${state.session.token_type} ${state.session.access_token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });

  if (res.status === 401 && retry && state.session?.refresh_token) {
    await refreshTokens();
    return apiFetch(path, { method, body, query }, false);
  }
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status, data });
  return data;
}

// ---------- auth flows ----------

async function finishLogin(tokens) {
  const session = pickTokens(tokens);
  state.session = session;
  try {
    session.user = await apiFetch(`/users/${encodeURIComponent(session.userId)}`);
  } catch {
    session.user = null; // not needed for booking
  }
  saveSession(session);
  showBooking();
  resumeActiveBooking();
}

async function onSmsSend(e) {
  e.preventDefault();
  setError('login-error', '');
  const f = new FormData(e.target);
  const prefix = f.get('prefix').trim();
  const phone = f.get('phone').trim();
  try {
    await sendSmsCode(prefix, phone);
    state.smsIdentity = { prefix, phone };
    $('#code-row').classList.remove('hidden');
    $('#verify-sms-btn').classList.remove('hidden');
  } catch (err) {
    setError('login-error', `No s'ha pogut enviar el codi: ${err.message}`);
  }
}

async function onSmsVerify() {
  setError('login-error', '');
  if (!state.smsIdentity) return setError('login-error', 'Primer demana el codi.');
  const code = new FormData($('#login-sms')).get('code').trim();
  try {
    const tokens = await requestToken({
      grant_type: 'password',
      username: `${state.smsIdentity.prefix}@${state.smsIdentity.phone}`,
      password: code,
    });
    await finishLogin(tokens);
  } catch (err) {
    setError('login-error', `Codi incorrecte o error: ${err.message}`);
  }
}

async function onPasswordLogin(e) {
  e.preventDefault();
  setError('login-error', '');
  const f = new FormData(e.target);
  try {
    const tokens = await requestToken({
      grant_type: 'password',
      username: f.get('email'),
      password: f.get('password'),
    });
    await finishLogin(tokens);
  } catch (err) {
    setError('login-error', `No s'ha pogut entrar: ${err.message}`);
  }
}

function logout() {
  leaveTrip(); // the stored booking stays, so the same user picks it up again after signing in
  state.session = null;
  clearSession();
  showLogin();
}

// ---------- views ----------

function showLogin() {
  $('#booking-view').classList.add('hidden');
  $('#history-view').classList.add('hidden');
  $('#token-view').classList.add('hidden');
  $('#login-view').classList.remove('hidden');
  $('#logout-btn').classList.add('hidden');
  $('#history-btn').classList.add('hidden');
  $('#token-btn').classList.remove('hidden');
}

function showBooking() {
  $('#login-view').classList.add('hidden');
  $('#history-view').classList.add('hidden');
  $('#token-view').classList.add('hidden');
  $('#booking-view').classList.remove('hidden');
  $('#logout-btn').classList.remove('hidden');
  $('#history-btn').classList.remove('hidden');
  $('#token-btn').classList.remove('hidden');
  initMap();
  setTimeout(() => state.map.invalidateSize(), 0);
}

function setError(id, msg) {
  const el = document.getElementById(id);
  el.textContent = msg;
  el.classList.toggle('hidden', !msg);
}

// ---------- map (OpenStreetMap via Leaflet, no proprietary SDK) ----------

function initMap() {
  if (state.map) return;
  state.map = L.map('map').setView([41.3874, 2.1686], 13); // Barcelona
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors',
  }).addTo(state.map);
  state.map.on('click', async (e) => {
    if (!state.pickMode) return;
    const kind = state.pickMode;
    setPickMode(null);
    const { lat, lng } = e.latlng;
    const token = ++state.pickSeq[kind];
    resetQuote(); // the shown prices are for the point being replaced
    $('#map-hint').textContent = "Buscant l'adreça…";
    const address = await reverseGeocode(lat, lng);
    // Dropped if the field was changed meanwhile, a booking started, or the user signed out.
    if (token !== state.pickSeq[kind] || tripBusy() || !state.session) return;
    setPoint(kind, { lat, lng, address });
    $('#map-hint').textContent = 'Punt seleccionat. Pots arrossegar el marcador per ajustar-lo.';
  });
}

// kind: 'origin' | 'destination' | null. The next map click sets that point.
function setPickMode(kind) {
  state.pickMode = kind;
  document
    .querySelectorAll('[data-pick]')
    .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pick === kind)));
  $('#map').classList.toggle('picking', Boolean(kind));
  $('#map-hint').textContent = kind
    ? `Fes clic al mapa per triar ${kind === 'origin' ? "l'origen" : 'la destinació'}. Esc per cancel·lar.`
    : DEFAULT_HINT;
}

function setPoint(kind, { lat, lng, address }) {
  state.pickSeq[kind]++;
  // x = longitude, y = latitude (the official app sends them as strings)
  state[kind] = { x: String(lng), y: String(lat), address: address || `${lat.toFixed(5)}, ${lng.toFixed(5)}` };
  document.querySelector(`[name="${kind}"]`).value = state[kind].address;
  clearResults(kind);
  if (state.markers[kind]) state.markers[kind].remove();
  const marker = L.marker([lat, lng], {
    title: kind === 'origin' ? 'Origen' : 'Destinació',
    draggable: true,
  }).addTo(state.map);
  // While the marker is being moved, the shown prices no longer match it.
  marker.on('dragstart', resetQuote);
  marker.on('dragend', async () => {
    // Use the new coordinates straight away, so nothing can be priced or booked for the old ones.
    const p = marker.getLatLng();
    setPoint(kind, { lat: p.lat, lng: p.lng, address: null });
    const point = state[kind];
    point.addressPending = true; // Reserva waits for the street address
    const token = state.pickSeq[kind];
    const moved = await reverseGeocode(p.lat, p.lng);
    point.addressPending = false;
    // On a failed lookup the coordinates stay as the address, as for a map click.
    if (!moved || token !== state.pickSeq[kind] || tripBusy()) return;
    state[kind].address = moved; // same point, so the prices still apply
    document.querySelector(`[name="${kind}"]`).value = moved;
  });
  state.markers[kind] = marker;
  resetQuote();
  refreshEstimateButton();
  if (state.origin && state.destination) getEstimate();
}

function clearPoint(kind) {
  state.pickSeq[kind]++;
  state[kind] = null;
  if (state.markers[kind]) state.markers[kind].remove();
  delete state.markers[kind];
  resetQuote();
  refreshEstimateButton();
}

// Drops the prices, the chosen service and the route, so nothing can be booked for old points.
function resetQuote() {
  state.estimateSeq++;
  state.quote = null;
  state.services = [];
  state.info = {};
  state.selectedService = null;
  if (state.routeLine) state.routeLine.remove();
  state.routeLine = null;
  $('#services').innerHTML = '';
  $('#book-btn').classList.add('hidden');
  $('#book-btn').disabled = true;
  setError('booking-error', '');
}

async function reverseGeocode(lat, lng) {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`);
    const j = await r.json();
    return j.display_name || null;
  } catch {
    return null;
  }
}

// City results first, then the rest of the metro area, without repeats.
async function searchAddress(q) {
  const [city, metro] = await Promise.all([
    fetch(nominatimSearchUrl(q, CITY_BOX, true)).then((r) => r.json()),
    fetch(nominatimSearchUrl(q, METRO_BOX, false)).then((r) => r.json()),
  ]);
  return mergeSearchHits(city, metro);
}

// ---------- address search ----------

const resultsBox = (kind) => document.querySelector(`[data-results="${kind}"]`);

function clearResults(kind) {
  clearTimeout(state.searchTimers[kind]);
  state.searchSeq[kind]++; // a search still in flight will not show its results
  resultsBox(kind).innerHTML = '';
}

// Searches the text in one field and lists the hits under that field.
async function searchField(kind) {
  clearTimeout(state.searchTimers[kind]);
  const results = resultsBox(kind);
  const input = $(`[name="${kind}"]`);
  const q = input.value.trim();
  if (!q) return clearResults(kind);
  const seq = ++state.searchSeq[kind];
  results.textContent = 'Cercant…';
  try {
    const hits = await searchAddress(q);
    if (seq !== state.searchSeq[kind]) return; // the text changed meanwhile
    results.innerHTML = '';
    if (!hits.length) {
      results.textContent = 'Cap resultat. Prova amb una altra adreça o tria el punt al mapa.';
      return;
    }
    for (const h of hits) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = h.display_name;
      b.addEventListener('click', () => {
        setPoint(kind, { lat: +h.lat, lng: +h.lon, address: h.display_name });
        state.map.setView([+h.lat, +h.lon], 15);
        input.blur(); // closes the phone keyboard so the map is visible
      });
      b.addEventListener('keydown', (e) => onResultKey(e, kind, b));
      results.appendChild(b);
    }
  } catch (err) {
    if (seq === state.searchSeq[kind]) results.textContent = `Error de cerca: ${err.message}`;
  }
}

// Arrow keys move through the hits, Escape goes back to the field.
function onResultKey(e, kind, btn) {
  const input = $(`[name="${kind}"]`);
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    btn.nextElementSibling?.focus();
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    (btn.previousElementSibling || input).focus();
  } else if (e.key === 'Escape') {
    clearResults(kind);
    input.focus();
  }
}

function onAddressInput(kind) {
  const input = $(`[name="${kind}"]`);
  // The text no longer names the chosen point, so forget the point and its prices.
  if (state[kind] && input.value !== state[kind].address) clearPoint(kind);
  else state.pickSeq[kind]++; // a map click or location lookup still running must not overwrite the text
  clearTimeout(state.searchTimers[kind]);
  if (input.value.trim().length < 3) {
    clearResults(kind);
    return;
  }
  // Nominatim allows about one request per second, so wait for a pause in typing.
  state.searchTimers[kind] = setTimeout(() => searchField(kind), 1000);
}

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
    box.textContent = 'Aquest navegador no pot donar la ubicació. Escriu l’adreça o tria-la al mapa.';
    return;
  }
  const btn = $('#locate-btn');
  btn.disabled = true;
  box.textContent = 'Buscant la teva ubicació…';
  const token = ++state.pickSeq.origin;
  resetQuote(); // the shown prices are for the origin being replaced
  const stale = () => token !== state.pickSeq.origin || tripBusy() || !state.session;
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      const { latitude: lat, longitude: lng } = pos.coords;
      const address = await reverseGeocode(lat, lng);
      btn.disabled = tripBusy();
      if (stale()) return;
      setPoint('origin', { lat, lng, address });
      state.map.setView([lat, lng], 16);
    },
    (err) => {
      btn.disabled = tripBusy();
      if (stale()) return;
      box.textContent =
        err.code === err.PERMISSION_DENIED
          ? "Has denegat l'accés a la ubicació. Pots activar-lo a la configuració del navegador."
          : "No s'ha pogut obtenir la ubicació. Torna-ho a provar o escriu l'adreça.";
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
  );
}

function refreshEstimateButton() {
  $('#estimate-btn').disabled = !(state.origin && state.destination) || tripBusy();
}

// While a booking is active, the trip can't be changed and a second one can't be started.
function setTripLocked(locked, { keepQuote = false } = {}) {
  if (locked) setPickMode(null);
  for (const kind of ['origin', 'destination']) {
    if (locked) clearResults(kind);
    const dragging = state.markers[kind]?.dragging;
    if (dragging) {
      if (locked) dragging.disable();
      else dragging.enable();
    }
  }
  $('#address-form')
    .querySelectorAll('input, button')
    .forEach((el) => (el.disabled = locked));
  $('#services').classList.toggle('locked', locked);
  if (locked || !keepQuote) $('#book-btn').classList.add('hidden');
  if (!locked && !keepQuote) resetQuote();
  refreshEstimateButton();
  $('#map-hint').textContent = locked
    ? 'Tens una reserva en curs. Cancel·la-la o espera que acabi per demanar-ne una altra.'
    : DEFAULT_HINT;
}

// Stops tracking on this page and frees the form, without forgetting the stored booking.
function leaveTrip() {
  stopPolling();
  state.bookingId = null;
  clearTripMarkers();
  $('#cancel-btn').classList.add('hidden');
  $('#booking-status').textContent = '';
  showPaymentLink(null);
  setTripLocked(false);
}

// The 3DS2 link has its own line, so status updates from polling don't remove it.
function showPaymentLink(url) {
  const box = $('#payment-link');
  box.textContent = '';
  box.classList.toggle('hidden', !url);
  if (!url) return;
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = 'obre la pàgina de pagament 3DS2';
  box.append('Cal confirmar el pagament: ', a);
}

// The trip is over: forget it and free the form for a new one. The last status line stays.
function endTrip() {
  const status = $('#booking-status').textContent;
  clearActiveBooking();
  leaveTrip();
  $('#booking-status').textContent = status;
}

// Picks up tracking of this user's booking from a previous visit or sign-in.
function resumeActiveBooking() {
  const active = readActiveBooking();
  if (!active || state.bookingId) return;
  // A booking stored by another account stays for that account.
  if (active.userId != null && String(active.userId) !== String(state.session?.userId)) return;
  state.bookingId = active.id;
  setTripLocked(true);
  $('#cancel-btn').classList.remove('hidden');
  startPolling();
}

// ---------- estimate and booking ----------

async function getEstimate() {
  if (!state.origin || !state.destination || tripBusy()) return;
  resetQuote();
  const seq = state.estimateSeq;
  const { origin, destination } = state;
  $('#services').textContent = 'Calculant…';
  $('#estimate-btn').disabled = true;
  try {
    const data = await apiFetch('/booking/data-request', {
      query: {
        departureX: origin.x,
        departureY: origin.y,
        arrivalX: destination.x,
        arrivalY: destination.y,
        date: new Date().toISOString(),
        metodePagament: 0, // 0 = cash (Efectiu)
        detallMetodePagament: 0,
        immediat: true,
      },
    });
    if (seq !== state.estimateSeq) return; // the points changed while waiting
    const taxi = (data.groupService || []).find((g) => g.profileId === 0);
    state.services = taxi?.services || [];
    state.info = data.info || {};
    state.quote = { origin, destination };
    renderServices();
    drawRoute(state.info.wkt);
  } catch (err) {
    if (seq !== state.estimateSeq) return;
    $('#services').textContent = '';
    setError('booking-error', `No s'han pogut obtenir preus: ${err.message}`);
  } finally {
    refreshEstimateButton();
  }
}

function renderServices() {
  const box = $('#services');
  box.innerHTML = '';
  if (!state.services.length) {
    box.textContent = 'Cap servei disponible per a aquest trajecte.';
    return;
  }
  for (const s of state.services) {
    const el = document.createElement('div');
    el.className = 'service';
    const title = (s.title && (s.title[LOCALE] || s.title.es || s.title.en)) || `Servei ${s.id}`;
    el.innerHTML =
      `<div>${escapeHtml(title)}</div><div class="price">${escapeHtml(formatPrice(s))}</div>` +
      `<div class="meta">${escapeHtml(s.people ?? '?')} persones · ${escapeHtml(s.bagagge ?? '?')} maletes` +
      (state.info.distance ? ` · ${escapeHtml(formatDistance(state.info.distance, LOCALE))}` : '') +
      '</div>';
    el.addEventListener('click', () => selectService(s, el));
    box.appendChild(el);
  }
}

function selectService(s, el) {
  if (tripBusy()) return;
  state.selectedService = s;
  document.querySelectorAll('.service').forEach((n) => n.classList.remove('selected'));
  el.classList.add('selected');
  const book = $('#book-btn');
  book.classList.remove('hidden');
  book.disabled = false;
}

async function createBooking() {
  if (!state.selectedService || tripBusy()) return;
  setError('booking-error', '');
  if (!quoteMatches(state.quote, state.origin, state.destination)) {
    resetQuote();
    refreshEstimateButton();
    return setError('booking-error', 'Les adreces han canviat. Torna a calcular els preus.');
  }
  const s = state.selectedService;
  const body = {
    responseVersion: 1,
    requestHash: `${state.session.userId}${s.id}${Date.now()}`,
    userId: state.session.userId,
    date: new Date().toISOString(),
    departureX: state.origin.x,
    departureY: state.origin.y,
    departureAddress: state.origin.address,
    arrivalX: state.destination.x,
    arrivalY: state.destination.y,
    arrivalAddress: state.destination.address,
    inmediate: true,
    type: +s.id,
    comments: '',
    motiu: null,
    paymentMethod: 0, // cash
    detallMetodePagament: 0,
    chanel: 0, // integer enum: 0 = Android, 1 = iOS (backend rejects strings)
    recorregut: state.info.wkt,
    distance: state.info.distance,
    time: state.info.time,
    key: s.key || null,
    price: s.price,
    priceEstimateMin: s.priceStimate?.[0],
    priceEstimateMax: s.priceStimate?.[1],
    passatgeNom: null,
    passatgeTelf: null,
    fixat: false,
  };
  if (state.origin.addressPending || state.destination.addressPending) {
    return setError('booking-error', "Encara estem buscant l'adreça. Torna-ho a provar en un moment.");
  }
  // Lock before sending, so the trip can't change and a second booking can't start meanwhile.
  state.bookingInFlight = true;
  setTripLocked(true);
  $('#booking-status').textContent = 'Enviant la reserva…';
  const userId = state.session.userId;
  // Signed out, or another session imported, while the request was out.
  const sessionChanged = () => String(state.session?.userId) !== String(userId);
  try {
    const res = await apiFetch('/booking', { method: 'POST', body });
    state.bookingInFlight = false;
    saveActiveBooking(res.serviceId, userId); // resumed on that user's next sign-in if they left meanwhile
    if (sessionChanged()) return refreshEstimateButton();
    state.bookingId = res.serviceId;
    setTripLocked(true);
    $('#booking-status').textContent = `Reserva creada (${res.serviceId}).`;
    if (res.payment3ds2 && res.url3ds2) showPaymentLink(res.url3ds2);
    startPolling(); // also after 3DS2, so a failed or abandoned payment (status 55) frees the form
    $('#cancel-btn').classList.remove('hidden');
  } catch (err) {
    state.bookingInFlight = false;
    if (sessionChanged()) return refreshEstimateButton();
    $('#booking-status').textContent = '';
    setTripLocked(false, { keepQuote: true });
    $('#book-btn').classList.remove('hidden');
    $('#book-btn').disabled = false;
    const detail = err.data == null ? '' : typeof err.data === 'string' ? err.data : JSON.stringify(err.data);
    setError(
      'booking-error',
      `No s'ha pogut crear la reserva: ${err.message}${detail ? ` · ${detail.slice(0, 400)}` : ''}`,
    );
  }
}

function startPolling() {
  stopPolling();
  const tick = async () => {
    const id = state.bookingId;
    if (!id) return;
    try {
      const b = await apiFetch(`/booking/${encodeURIComponent(id)}`);
      if (state.bookingId !== id) return; // the trip ended or changed while waiting
      const code = b?.status ?? b?.estat;
      const vehicle = [b?.marca, b?.matricula].filter(Boolean).join(' · ');
      $('#booking-status').textContent =
        `Estat: ${STATUS_LABELS[code] || `Estat ${code ?? '?'}`}` + (vehicle ? ` — ${vehicle}` : '');
      drawTracking(b?.tracking);
      if (code === 5 || code === 6 || code === 55) endTrip();
    } catch (err) {
      if (state.bookingId !== id) return;
      if (err.status === 403 || err.status === 404) {
        // This account can't read the booking, so it can't track or cancel it either.
        $('#booking-status').textContent = "No s'ha trobat la reserva en curs.";
        endTrip();
        return;
      }
      $('#booking-status').textContent = `No s'ha pogut consultar l'estat: ${err.message}`;
    }
  };
  tick();
  state.pollTimer = setInterval(tick, 8000);
}

// The active booking id survives reloads, so tracking can resume (per-browser convenience only).
const ACTIVE_BOOKING_KEY = 'gw-active-booking';
function saveActiveBooking(id, userId) {
  try {
    localStorage.setItem(ACTIVE_BOOKING_KEY, JSON.stringify({ id: String(id), userId }));
  } catch {
    /* ignore */
  }
}
function readActiveBooking() {
  try {
    return parseActiveBooking(localStorage.getItem(ACTIVE_BOOKING_KEY));
  } catch {
    return null;
  }
}
function clearActiveBooking() {
  try {
    localStorage.removeItem(ACTIVE_BOOKING_KEY);
  } catch {
    /* ignore */
  }
}
function clearTripMarkers() {
  if (state.car) {
    state.car.remove();
    state.car = null;
  }
  if (state.trail) {
    state.trail.remove();
    state.trail = null;
  }
}

// Shows the taxi's last tracked position (x = lng, y = lat) and its trail.
function drawTracking(wkt) {
  if (!wkt || !state.map) return;
  const nums = [...String(wkt).matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => +m[0]);
  const pts = [];
  for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i + 1], nums[i]]);
  if (!pts.length) return;
  const last = pts[pts.length - 1];
  if (state.trail) state.trail.remove();
  state.trail = L.polyline(pts, { color: '#f2a900', weight: 4, dashArray: '6 6' }).addTo(state.map);
  if (state.car) {
    state.car.setLatLng(last);
  } else {
    state.car = L.marker(last, {
      icon: L.divIcon({ className: 'car-icon', html: '🚕', iconSize: [28, 28], iconAnchor: [14, 14] }),
      title: 'Taxi',
    }).addTo(state.map);
  }
}

function stopPolling() {
  if (state.pollTimer) clearInterval(state.pollTimer);
  state.pollTimer = null;
}

async function cancelBooking() {
  if (!state.bookingId) return;
  if (!confirm('Vols cancel·lar aquesta reserva?')) return;
  try {
    await apiFetch(`/booking/${encodeURIComponent(state.bookingId)}/cancel`, {
      method: 'PUT',
      body: {},
      query: { clientId: CLIENT_ID },
    });
    endTrip();
    $('#booking-status').textContent = 'Reserva cancel·lada.';
  } catch (err) {
    setError('booking-error', `No s'ha pogut cancel·lar: ${err.message}`);
  }
}

// Best-effort: draw the route if wkt looks like "LINESTRING(lng lat, ...)".
function drawRoute(wkt) {
  if (state.routeLine) state.routeLine.remove();
  state.routeLine = null;
  if (!wkt) return;
  const nums = [...String(wkt).matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => +m[0]);
  const pts = [];
  for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i + 1], nums[i]]); // [lat, lng]
  if (pts.length < 2) return;
  state.routeLine = L.polyline(pts, { color: '#1f8a4c', weight: 5 }).addTo(state.map);
  state.map.fitBounds(state.routeLine.getBounds(), { padding: [30, 30] });
}

// ---------- history (taxi bookings: GET /booking-rent/user/{id}, details: GET /booking/{id}) ----------

const PAYMENT_LABELS = { 0: 'Efectiu', 1: 'Targeta', 2: 'Empresa', 3: 'Efectiu i empresa', 4: 'TPV' };

function showHistory() {
  $('#booking-view').classList.add('hidden');
  $('#history-view').classList.remove('hidden');
  loadHistory();
}

function showBookingFromHistory() {
  $('#history-view').classList.add('hidden');
  $('#booking-view').classList.remove('hidden');
  if (state.map) setTimeout(() => state.map.invalidateSize(), 0);
}

async function loadHistory() {
  const list = $('#history-list');
  list.textContent = 'Carregant…';
  try {
    const data = await apiFetch(`/booking-rent/user/${encodeURIComponent(state.session.userId)}`, {
      query: { size: 50 },
    });
    const bookings = (data && data.booking) || [];
    if (!bookings.length) {
      list.textContent = 'No tens reserves.';
      return;
    }
    list.innerHTML = '';
    for (const b of bookings) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'history-row';
      row.innerHTML =
        `<span class="when">${escapeHtml(formatDate(b.dataServei, LOCALE))}</span>` +
        `<span class="route">${escapeHtml(shortAddress(b.origenAddress))} → ${escapeHtml(shortAddress(b.destiAddress))}</span>` +
        `<span class="status">${escapeHtml(STATUS_LABELS[b.estat] || `Estat ${b.estat}`)}</span>`;
      row.addEventListener('click', () => loadBookingDetail(b.id));
      list.appendChild(row);
    }
  } catch (err) {
    list.textContent = `No s'ha pogut carregar l'historial: ${err.message}`;
  }
}

async function loadBookingDetail(id) {
  const box = $('#history-detail');
  box.textContent = 'Carregant…';
  try {
    const b = await apiFetch(`/booking/${encodeURIComponent(id)}`);
    const rows = [
      ['Reserva', b.id],
      ['Data', formatDate(b.dataServei, LOCALE)],
      ['Estat', STATUS_LABELS[b.estat] || `Estat ${b.estat}`],
      ['Servei', (b.tipusServeiI18n && (b.tipusServeiI18n[LOCALE] || b.tipusServeiI18n.es)) || ''],
      ['Origen', b.origenAddress],
      ['Destinació', b.destiAddress],
      ['Preu estimat', b.importEstimatMin != null ? `${b.importEstimatMin} – ${b.importEstimatMax} €` : ''],
      ['Preu final', +b.import > 0 ? `${b.import} €` : ''],
      ['Distància estimada', b.distanciaEstimada ? formatDistance(b.distanciaEstimada, LOCALE) : ''],
      ['Durada estimada', b.duradaEstimada || ''],
      ['Distància real', +b.realDistance > 0 ? formatDistance(b.realDistance, LOCALE) : ''],
      ['Durada real', b.realDuration || ''],
      ['Vehicle', [b.marca, b.matricula].filter(Boolean).join(' · ')],
      ['Pagament', PAYMENT_LABELS[b.metodePagament] || ''],
      ['Assignada', formatDate(b.dataAssignacio, LOCALE)],
      ['Finalitzada', formatDate(b.dataFinalitzacio, LOCALE)],
      ['Cancel·lada', formatDate(b.dataCancelacio, LOCALE)],
    ].filter(([, v]) => v !== '' && v != null);
    box.innerHTML =
      `<dl class="details">${rows.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`).join('')}</dl>` +
      (hasPlannedRoute(b)
        ? '<p class="hint trip-legend">Línia verda: recorregut GPS real · discontínua: ruta prevista</p>'
        : '<p class="hint trip-legend">Línia verda: recorregut GPS real</p>') +
      '<div id="trip-map" class="trip-map"></div>';
    drawTripMap(b);
  } catch (err) {
    box.textContent = `No s'han pogut carregar els detalls: ${err.message}`;
  }
}

let tripMap = null;

// Draws the real GPS trail of a finished or cancelled trip, plus the planned route.
function drawTripMap(b) {
  const el = document.getElementById('trip-map');
  if (!el) return;
  const gps = parseLineString(b.tracking);
  const planned = hasPlannedRoute(b) ? parseLineString(b.recorregutEstimat) : [];
  if (gps.length < 2 && planned.length < 2) {
    el.textContent = 'Aquesta reserva no té dades GPS.';
    return;
  }
  if (tripMap) {
    tripMap.remove();
    tripMap = null;
  }
  tripMap = L.map(el);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors',
  }).addTo(tripMap);
  if (planned.length > 1) {
    L.polyline(planned, { color: '#7a8a80', weight: 3, dashArray: '4 6' }).addTo(tripMap);
  }
  if (gps.length > 1) {
    L.polyline(gps, { color: '#1f8a4c', weight: 5 }).addTo(tripMap);
  }
  const start = gps[0] || planned[0];
  const end = gps[gps.length - 1] || planned[planned.length - 1];
  L.circleMarker(start, { radius: 7, color: '#1f8a4c', fillColor: '#1f8a4c', fillOpacity: 1 })
    .bindTooltip('Inici')
    .addTo(tripMap);
  L.circleMarker(end, { radius: 7, color: '#b3261e', fillColor: '#b3261e', fillOpacity: 1 })
    .bindTooltip('Final')
    .addTo(tripMap);
  tripMap.fitBounds(L.latLngBounds([...gps, ...planned]), { padding: [20, 20] });
}

// ---------- token export and import ----------
// The token is the session's bearer token. Export only the fields needed to sign in again (no personal data).

function showTokenView() {
  $('#login-view').classList.add('hidden');
  $('#booking-view').classList.add('hidden');
  $('#history-view').classList.add('hidden');
  $('#token-view').classList.remove('hidden');
  $('#token-export').classList.toggle('hidden', !state.session);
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
  if (state.session) showBookingFromHistory();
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
    $('#token-status').textContent = 'Sessió copiada al porta-retalls.';
  } catch {
    $('#token-status').textContent = "No s'ha pogut copiar: selecciona el text manualment.";
  }
}

async function importToken() {
  setError('token-error', '');
  $('#token-status').textContent = '';
  let t;
  try {
    t = JSON.parse($('#token-input').value.trim());
  } catch {
    return setError('token-error', 'El text no és JSON vàlid.');
  }
  if (!t || typeof t.access_token !== 'string' || !t.access_token || t.userId == null) {
    return setError('token-error', 'Falta access_token o userId.');
  }
  const session = { ...exportableSession(t), token_type: t.token_type || 'bearer' };
  state.session = session;
  saveSession(session);
  leaveTrip(); // the previous account's booking must not keep polling
  $('#token-input').value = '';
  try {
    session.user = await apiFetch(`/users/${encodeURIComponent(session.userId)}`);
    saveSession(session);
  } catch {
    session.user = null; // the token may be invalid: the booking view will show errors on use
  }
  showBooking();
  resumeActiveBooking();
}

// ---------- language ----------

function setLocale(code) {
  LOCALE = code;
  document.documentElement.lang = code;
  $('#lang-select').value = code;
  if (state.services.length) renderServices();
}

// ---------- wiring ----------

function init() {
  const langSelect = $('#lang-select');
  const supported = [...langSelect.options].map((o) => o.value);
  // Saved choice, then config.js, then Catalan.
  setLocale(resolveLocale(supported, readLocale(), CFG.locale, 'ca'));
  const version = window.GW_VERSION || 'dev';
  $('#app-version').textContent = version.slice(0, 7);
  $('#app-version').title = `Versió ${version}`;
  langSelect.addEventListener('change', () => {
    saveLocale(langSelect.value);
    setLocale(langSelect.value);
  });

  document.querySelectorAll('.tab').forEach((btn) =>
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b === btn));
      $('#login-sms').classList.toggle('hidden', btn.dataset.tab !== 'sms');
      $('#login-password').classList.toggle('hidden', btn.dataset.tab !== 'password');
      setError('login-error', '');
    }),
  );
  $('#login-sms').addEventListener('submit', onSmsSend);
  $('#verify-sms-btn').addEventListener('click', onSmsVerify);
  $('#login-password').addEventListener('submit', onPasswordLogin);
  $('#logout-btn').addEventListener('click', logout);
  $('#history-btn').addEventListener('click', showHistory);
  $('#history-back-btn').addEventListener('click', showBookingFromHistory);
  $('#token-btn').addEventListener('click', showTokenView);
  $('#login-import-btn').addEventListener('click', showTokenView);
  $('#token-back-btn').addEventListener('click', closeTokenView);
  $('#token-reveal-btn').addEventListener('click', revealToken);
  $('#token-copy-btn').addEventListener('click', copyToken);
  $('#token-hide-btn').addEventListener('click', hideRevealedToken);
  $('#token-import-btn').addEventListener('click', importToken);

  // The form has no submit button: typing, Enter and the Cerca buttons each search one field.
  $('#address-form').addEventListener('submit', (e) => e.preventDefault());
  for (const kind of ['origin', 'destination']) {
    const input = $(`[name="${kind}"]`);
    input.addEventListener('input', () => onAddressInput(kind));
    input.addEventListener('keydown', (e) => onAddressKey(e, kind));
    $(`[data-search="${kind}"]`).addEventListener('click', () => searchField(kind));
  }
  document
    .querySelectorAll('[data-pick]')
    .forEach((btn) =>
      btn.addEventListener('click', () => setPickMode(state.pickMode === btn.dataset.pick ? null : btn.dataset.pick)),
    );
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.pickMode) setPickMode(null);
  });
  $('#locate-btn').addEventListener('click', useMyLocation);
  $('#estimate-btn').addEventListener('click', getEstimate);
  $('#book-btn').addEventListener('click', createBooking);
  $('#cancel-btn').addEventListener('click', cancelBooking);

  const saved = loadSession();
  if (saved?.access_token) {
    state.session = saved;
    showBooking();
    resumeActiveBooking();
  } else {
    showLogin();
  }
}

init();
