// Green Wheel: static web frontend that calls the Taxi Ecològic REST API directly from the browser.
// No backend of our own. Configuration lives in config.js.
import {
  escapeHtml,
  exportableSession,
  formatDate,
  formatDistance,
  formatPrice,
  hasPlannedRoute,
  parseLineString,
  resolveLocale,
  shortAddress,
} from './lib/format.js';
import { needsRefresh } from './lib/token.js';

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
};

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
  if (!res.ok) {
    throw Object.assign(new Error(data.error_description || data.error || `HTTP ${res.status}`), {
      status: res.status,
    });
  }
  return data;
}

async function refreshTokens() {
  const tokens = await requestToken({ grant_type: 'refresh_token', refresh_token: state.session.refresh_token });
  state.session = { ...state.session, ...pickTokens(tokens) };
  saveSession(state.session);
}

// Shared by concurrent requests, so the refresh token is used once per expiry.
let refreshing = null;
function refreshSession() {
  refreshing ??= refreshTokens().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

// Signs out only when the server rejects the refresh token. A network error keeps the session,
// so a short outage doesn't log the user out.
async function refreshOrSignOut() {
  try {
    await refreshSession();
  } catch (err) {
    if (![400, 401, 403].includes(err.status)) throw err;
    logout();
    setError('login-error', 'La sessió ha caducat. Torna a entrar.');
    throw Object.assign(new Error('Session expired'), { status: 401 });
  }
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
  if (state.session?.refresh_token && needsRefresh(state.session.access_token)) await refreshOrSignOut();
  const url = new URL(API + path);
  if (query) for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  const headers = {};
  if (state.session) headers.Authorization = `${state.session.token_type} ${state.session.access_token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });

  if (res.status === 401 && retry && state.session?.refresh_token) {
    await refreshOrSignOut();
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
  stopPolling();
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
  $('#token-btn').classList.add('hidden');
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
    state.pickMode = null;
    const { lat, lng } = e.latlng;
    const address = await reverseGeocode(lat, lng);
    setPoint(kind, { lat, lng, address });
    $('#map-hint').textContent = 'Punt seleccionat.';
  });
}

function setPoint(kind, { lat, lng, address }) {
  // x = longitude, y = latitude (the official app sends them as strings)
  state[kind] = { x: String(lng), y: String(lat), address: address || `${lat.toFixed(5)}, ${lng.toFixed(5)}` };
  document.querySelector(`[name="${kind}"]`).value = state[kind].address;
  if (state.markers[kind]) state.markers[kind].remove();
  state.markers[kind] = L.marker([lat, lng], { title: kind === 'origin' ? 'Origen' : 'Destinació' }).addTo(state.map);
  refreshEstimateButton();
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

async function searchAddress(q) {
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`);
  return r.json();
}

// ---------- address search ----------

async function onAddressSubmit(e) {
  e.preventDefault();
  const results = $('#search-results');
  results.innerHTML = '';
  const kind = state.pickMode || 'origin';
  const q = new FormData(e.target).get(kind) || '';
  if (!q.trim()) return;
  try {
    const hits = await searchAddress(q);
    if (!hits.length) {
      results.textContent = 'Cap resultat.';
      return;
    }
    for (const h of hits) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = h.display_name;
      b.addEventListener('click', () => {
        setPoint(kind, { lat: +h.lat, lng: +h.lon, address: h.display_name });
        state.map.setView([+h.lat, +h.lon], 15);
        results.innerHTML = '';
      });
      results.appendChild(b);
    }
  } catch (err) {
    results.textContent = `Error de cerca: ${err.message}`;
  }
}

function refreshEstimateButton() {
  $('#estimate-btn').disabled = !(state.origin && state.destination);
}

// ---------- estimate and booking ----------

async function getEstimate() {
  setError('booking-error', '');
  state.selectedService = null;
  $('#book-btn').classList.add('hidden');
  $('#services').textContent = 'Calculant…';
  try {
    const data = await apiFetch('/booking/data-request', {
      query: {
        departureX: state.origin.x,
        departureY: state.origin.y,
        arrivalX: state.destination.x,
        arrivalY: state.destination.y,
        date: new Date().toISOString(),
        metodePagament: 0, // 0 = cash (Efectiu)
        detallMetodePagament: 0,
        immediat: true,
      },
    });
    const taxi = (data.groupService || []).find((g) => g.profileId === 0);
    state.services = taxi?.services || [];
    state.info = data.info || {};
    renderServices();
    drawRoute(state.info.wkt);
  } catch (err) {
    $('#services').textContent = '';
    setError('booking-error', `No s'han pogut obtenir preus: ${err.message}`);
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
  state.selectedService = s;
  document.querySelectorAll('.service').forEach((n) => n.classList.remove('selected'));
  el.classList.add('selected');
  const book = $('#book-btn');
  book.classList.remove('hidden');
  book.disabled = false;
}

async function createBooking() {
  if (!state.selectedService) return;
  setError('booking-error', '');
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
  $('#book-btn').disabled = true;
  try {
    const res = await apiFetch('/booking', { method: 'POST', body });
    state.bookingId = res.serviceId;
    saveActiveBooking(res.serviceId);
    if (res.payment3ds2 && res.url3ds2) {
      const a = document.createElement('a');
      a.href = res.url3ds2;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = 'obre la pàgina de pagament 3DS2';
      $('#booking-status').textContent = 'Cal confirmar el pagament: ';
      $('#booking-status').appendChild(a);
    } else {
      $('#booking-status').textContent = `Reserva creada (${res.serviceId}).`;
      startPolling();
    }
    $('#cancel-btn').classList.remove('hidden');
  } catch (err) {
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
    if (!state.bookingId) return;
    try {
      const b = await apiFetch(`/booking/${encodeURIComponent(state.bookingId)}`);
      const code = b?.status ?? b?.estat;
      const vehicle = [b?.marca, b?.matricula].filter(Boolean).join(' · ');
      $('#booking-status').textContent =
        `Estat: ${STATUS_LABELS[code] || `Estat ${code ?? '?'}`}` + (vehicle ? ` — ${vehicle}` : '');
      drawTracking(b?.tracking);
      if (code === 5 || code === 6 || code === 55) {
        stopPolling();
        clearActiveBooking();
        $('#cancel-btn').classList.add('hidden');
        setError('booking-error', '');
      }
    } catch (err) {
      $('#booking-status').textContent = `No s'ha pogut consultar l'estat: ${err.message}`;
    }
  };
  tick();
  state.pollTimer = setInterval(tick, 8000);
}

// The active booking id survives reloads, so tracking can resume (per-browser convenience only).
const ACTIVE_BOOKING_KEY = 'gw-active-booking';
function saveActiveBooking(id) {
  try {
    localStorage.setItem(ACTIVE_BOOKING_KEY, String(id));
  } catch {
    /* ignore */
  }
}
function readActiveBooking() {
  try {
    return localStorage.getItem(ACTIVE_BOOKING_KEY);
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
    stopPolling();
    clearActiveBooking();
    $('#booking-status').textContent = 'Reserva cancel·lada.';
    $('#cancel-btn').classList.add('hidden');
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
  clearActiveBooking(); // the previous account's active booking must not keep polling
  $('#token-input').value = '';
  try {
    session.user = await apiFetch(`/users/${encodeURIComponent(session.userId)}`);
    saveSession(session);
  } catch {
    session.user = null; // the token may be invalid: the booking view will show errors on use
  }
  showBooking();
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

  $('#address-form').addEventListener('submit', onAddressSubmit);
  document.querySelectorAll('[data-pick]').forEach((btn) =>
    btn.addEventListener('click', () => {
      state.pickMode = btn.dataset.pick;
      $('#map-hint').textContent =
        `Fes clic al mapa per triar ${state.pickMode === 'origin' ? "l'origen" : 'la destinació'}.`;
    }),
  );
  $('#estimate-btn').addEventListener('click', getEstimate);
  $('#book-btn').addEventListener('click', createBooking);
  $('#cancel-btn').addEventListener('click', cancelBooking);

  const saved = loadSession();
  if (saved?.access_token) {
    state.session = saved;
    showBooking();
    const activeId = readActiveBooking();
    if (activeId) {
      state.bookingId = activeId;
      $('#cancel-btn').classList.remove('hidden');
      startPolling();
    }
  } else {
    showLogin();
  }
}

init();
