// A page that loads Green Wheel from public/ with every outside request answered locally, so the tests
// never reach the real taxi API (no real bookings) and work offline.
import { test as base, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
};
// A 1x1 transparent PNG for the map tiles.
const TILE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

async function serveFile(route, path, headers = {}) {
  const body = await readFile(path);
  await route.fulfill({ body, contentType: TYPES[extname(path)] || 'application/octet-stream', headers });
}

export const SESSION = { access_token: 'test-token', refresh_token: 'r', token_type: 'Bearer', userId: 42 };

export const API = {
  estimate: {
    groupService: [
      {
        profileId: 0,
        services: [
          {
            id: 1,
            title: { ca: 'Taxi Eco', es: 'Taxi Eco' },
            people: 4,
            bagagge: 2,
            closedPrice: false,
            priceStimate: [11.65, 14.55],
          },
        ],
      },
    ],
    info: { wkt: 'LINESTRING(2.1404 41.3790, 2.1870 41.4036)', distance: '3.951', time: 720 },
  },
  history: {
    booking: [
      {
        id: 901,
        estat: 5,
        dataServei: '2026-11-30T10:00:00Z',
        origenAddress: 'Estació de Sants',
        destiAddress: 'Plaça de les Glòries',
      },
    ],
  },
  detail: {
    id: 901,
    estat: 5,
    dataServei: '2026-11-30T10:00:00Z',
    origenAddress: 'Estació de Sants',
    destiAddress: 'Plaça de les Glòries',
    recorregutEstimat: 'LINESTRING(2.1404 41.3790, 2.1870 41.4036)',
    tracking: 'LINESTRING(2.1404 41.3790, 2.1600 41.3900, 2.1870 41.4036)',
    importEstimatMin: 11.65,
    importEstimatMax: 14.55,
    import: '12.40',
    marca: 'Toyota',
    matricula: '1234ABC',
    metodePagament: 0,
  },
  // Bookings in progress, made by phone. Invented values in the shape the API sends.
  phoneBooking: {
    id: 501,
    estat: 1.0,
    dataCreacio: '2026-11-30T10:00:00.000Z',
    dataServei: '2026-11-30T10:00:00.000Z',
    origenAddress: 'Sagrada Família, Barcelona',
    origenX: '2.1744',
    origenY: '41.4036',
    // A phone operator can type just the city: the API places it at the city centre.
    destiAddress: 'bcn, España',
    destiX: '2.1686',
    destiY: '41.3874',
    recorregutEstimat: 'LINESTRING(2.1744 41.4036, 2.1686 41.3874)',
    importEstimatMin: 11.7,
    importEstimatMax: 14.6,
    observacions: 'AVISAT DE RETARD DE 15 MINUTS ',
    tracking: null,
  },
  assignedBooking: {
    id: 502,
    estat: 2.0,
    dataCreacio: '2026-11-30T11:00:00.000Z',
    dataServei: '2026-11-30T11:00:00.000Z',
    dataAssignacio: '2026-11-30T11:03:00.000Z',
    origenAddress: 'Estació de Sants',
    origenX: '2.1404',
    origenY: '41.3790',
    destiAddress: 'Plaça de les Glòries',
    destiX: '2.1870',
    destiY: '41.4036',
    recorregutEstimat: 'LINESTRING(2.1404 41.3790, 2.1600 41.3900, 2.1870 41.4036)',
    importEstimatMin: 11.65,
    importEstimatMax: 14.55,
    observacions: 'AVISAT DE RETARD DE 15 MINUTS',
    marca: 'Toyota',
    matricula: '1234ABC',
    tracking: null,
  },
  // A taxi on its way to a pickup at Estació de Sants. Made-up data: no real booking, person or car.
  active: {
    id: 902,
    estat: 2,
    dataCreacio: '2026-12-01T09:00:00Z',
    dataServei: '2026-12-01T09:00:00Z',
    dataAssignacio: '2026-12-01T09:02:41Z',
    origenAddress: 'Estació de Sants',
    origenX: '2.1404',
    origenY: '41.379',
    destiAddress: 'Plaça de les Glòries',
    marca: 'Marca Model',
    matricula: '1234BCD',
    // The first point twice, as the API sends it, then a point about 110 m from the pickup.
    tracking: 'LINESTRING(2.1420 41.3810, 2.1420 41.3810, 2.1404 41.3800)',
  },
};

/** The short entry GET /booking/user/{id}/active gives for a booking. */
export function activeEntry(b) {
  const { id, estat, dataServei, origenAddress, destiAddress } = b;
  return { id, estat, dataServei, origenAddress, destiAddress, metodePagament: 0, tipusServei: 0, inmediat: true };
}

const PLACES = {
  sants: { place_id: 1, osm_type: 'node', osm_id: 1, lat: '41.3790', lon: '2.1404', display_name: 'Estació de Sants' },
  glories: {
    place_id: 2,
    osm_type: 'node',
    osm_id: 2,
    lat: '41.4036',
    lon: '2.1870',
    display_name: 'Plaça de les Glòries',
  },
};

export const test = base.extend({
  // What GET /booking/user/{id}/active answers. Set it with test.use({ activeBookings: [...] }).
  activeBookings: [[], { option: true }],
  // What GET /users/{id} answers: the profile. Set it with test.use({ profile: {...} }).
  profile: [{ id: 42 }, { option: true }],
  // What public/version.js sets, in place of the file generated from git. Set it with test.use({ version }).
  version: ['dev', { option: true }],
  // Requests to the taxi API (or GitHub's, outside a preview) that the tests did not expect, so a test can assert there were none.
  // eslint-disable-next-line no-empty-pattern -- Playwright fixtures must destructure their first argument
  unexpected: async ({}, use) => {
    await use([]);
  },
  // Console errors and uncaught exceptions on the page.
  pageErrors: async ({ page }, use) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
    await use(errors);
  },
  page: async ({ page, unexpected, activeBookings, profile, version }, use) => {
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.host === 'greenwheel.test') {
        if (url.pathname === '/version.js') {
          return route.fulfill({ body: `window.GW_VERSION = '${version}';`, contentType: 'text/javascript' });
        }
        const path = normalize(join(ROOT, 'public', url.pathname === '/' ? 'index.html' : url.pathname));
        if (!path.startsWith(join(ROOT, 'public'))) return route.abort();
        return serveFile(route, path);
      }
      // A PR preview: raw.githack serves the commit's public/ folder, without the uncommitted version.js.
      if (url.host === 'raw.githack.com') {
        const m = url.pathname.match(/^\/[^/]+\/[^/]+\/[0-9a-f]{40}\/public\/(.+)$/);
        if (!m || m[1] === 'version.js') return route.fulfill({ status: 404, body: '404: Not Found' });
        const path = normalize(join(ROOT, 'public', m[1]));
        if (!path.startsWith(join(ROOT, 'public'))) return route.abort();
        return serveFile(route, path);
      }
      // GitHub's list of the PRs holding a commit, which a PR preview asks for.
      if (url.host === 'api.github.com') {
        const m = url.pathname.match(/^\/repos\/sergimn\/GreenWheel\/commits\/([0-9a-f]{40})\/pulls$/);
        if (!m) return route.abort();
        // Only a raw.githack preview asks: the Pages deploy and local copies have version.js.
        if (new URL(route.request().frame().url()).host !== 'raw.githack.com')
          unexpected.push(`GitHub ${url.pathname}`);
        return route.fulfill({ json: [{ number: 30, state: 'open', head: { sha: m[1] } }] });
      }
      // Leaflet and the country list's data come from node_modules. Each must be the version the page asks
      // for, or its SRI hash fails.
      if (url.host === 'unpkg.com') {
        const m = url.pathname.match(/^\/(leaflet|libphonenumber-js)@([\d.]+)\/(.+)$/);
        if (!m || (m[1] === 'leaflet' ? !m[3].startsWith('dist/') : m[3] !== 'metadata.min.json')) {
          unexpected.push(`unpkg ${url.pathname}`);
          return route.abort();
        }
        const dir = join(ROOT, 'node_modules', m[1]);
        const { version } = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'));
        expect(m[2], `package.json devDependency ${m[1]} must match the version the page loads`).toBe(version);
        return serveFile(route, join(dir, m[3]), { 'access-control-allow-origin': '*' });
      }
      if (url.host === 'tile.openstreetmap.org') {
        return route.fulfill({ body: TILE, contentType: 'image/png' });
      }
      if (url.host === 'nominatim.openstreetmap.org') {
        const q = (url.searchParams.get('q') || '').toLowerCase();
        const hits = Object.values(PLACES).filter((p) => q && p.display_name.toLowerCase().includes(q));
        return route.fulfill({ json: url.pathname === '/reverse' ? PLACES.sants : hits });
      }
      if (url.host === 'booking.taxiecologic.com') {
        const path = url.pathname.replace(/^\/api/, '');
        const method = route.request().method();
        if (method === 'GET' && path === '/booking/data-request') return route.fulfill({ json: API.estimate });
        if (method === 'GET' && path === `/booking-rent/user/${SESSION.userId}`) {
          return route.fulfill({ json: API.history });
        }
        if (method === 'GET' && path === `/booking/${API.detail.id}`) return route.fulfill({ json: API.detail });
        if (method === 'GET' && path === `/booking/user/${SESSION.userId}/active`) {
          return route.fulfill({ json: activeBookings });
        }
        for (const b of [API.active, API.phoneBooking, API.assignedBooking]) {
          if (method === 'GET' && path === `/booking/${b.id}`) return route.fulfill({ json: b });
        }
        if (method === 'GET' && path === `/users/${SESSION.userId}`) return route.fulfill({ json: profile });
        unexpected.push(`${method} ${path}`);
        return route.fulfill({ status: 500, json: { error: 'not mocked in e2e/fixtures.js' } });
      }
      return route.abort();
    });
    await use(page);
  },
});

/** Starts the page signed in, as if a session had been saved earlier. */
export async function signIn(page) {
  await page.addInitScript((session) => {
    localStorage.setItem('gw-session', JSON.stringify(session));
  }, SESSION);
}

/** Starts the page with a booking in progress, as if it had been made here earlier. */
export async function resumeBooking(page, id) {
  await page.addInitScript(
    ([bookingId, userId]) => {
      localStorage.setItem('gw-active-booking', JSON.stringify({ id: String(bookingId), userId }));
    },
    [id, SESSION.userId],
  );
}

/** Starts the page signed in and tracking a booking stored by an earlier visit. */
export async function signInTracking(page, id) {
  await signIn(page);
  await resumeBooking(page, id);
}

export { expect };
