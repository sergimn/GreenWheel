import { activeEntry, API, expect, resumeBooking, SESSION, signIn, signInTracking, test } from './fixtures.js';

/* global window, document -- the callbacks passed to addInitScript and evaluate run in the page */

test.afterEach(({ pageErrors, unexpected }) => {
  expect(pageErrors, 'console errors').toEqual([]);
  expect(unexpected, 'taxi API or GitHub requests without a mock').toEqual([]);
});

test('signed out: the login screen loads in Catalan', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#login-view')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Entra' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Envia codi' })).toBeVisible();
  await expect(page.locator('#token-btn')).toBeVisible();
  await expect(page.locator('#history-btn')).toBeHidden();
  await expect(page.locator('#app-version')).toHaveText('dev');
  await expect(page.locator('#app-version')).not.toHaveAttribute('href');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ca');
});

const COUNTRY_DATA = '**/libphonenumber-js@*/metadata.min.json';

test('login by SMS: the common countries show at once, every other one follows, and the one chosen sets the prefix sent', async ({
  page,
}) => {
  /** @type {any[]} */
  const sent = [];
  await page.route('**/api/oauth/deviceNumber**', (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ status: 200, body: '' });
  });
  // The country data is held back until the test lets it through
  /** @type {() => void} */
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(null)));
  await page.route(COUNTRY_DATA, async (route) => {
    await held;
    return route.fallback();
  });
  await page.goto('/');
  const country = page.locator('#login-sms select[name="prefix"]');
  await expect(page.getByLabel('País')).toHaveCount(1);
  await expect(country.locator('option')).toHaveText([
    '🇪🇸 Espanya (+34)',
    '🇦🇩 Andorra (+376)',
    '🇫🇷 França (+33)',
    '🇵🇹 Portugal (+351)',
    'Carregant més països…',
  ]);
  await expect(country.locator('option').last()).toBeDisabled();
  await country.selectOption({ label: '🇫🇷 França (+33)' });
  release();
  // Every country the data file holds: over 240, however many a later version lists
  await expect.poll(() => country.locator('option').count()).toBeGreaterThan(240);
  // The country chosen while the rest loaded stays chosen
  await expect(country.locator('option:checked')).toHaveText('🇫🇷 França (+33)');
  await country.selectOption({ label: '🇩🇪 Alemanya (+49)' });
  await page.getByLabel('Telèfon').fill('600000000');
  await page.getByRole('button', { name: 'Envia codi' }).click();
  await expect(page.getByLabel('Codi rebut')).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ prefix: '49', deviceNumber: '600000000' });
  // Another language renames the list and keeps the country chosen
  await page.locator('#lang-select').selectOption('en');
  await expect(country.locator('option:checked')).toHaveText('🇩🇪 Germany (+49)');
});

test('login by SMS: when the other countries cannot be loaded, the common ones still work', async ({
  page,
  pageErrors,
}) => {
  // Not the file the page pinned: the browser refuses it
  await page.route(COUNTRY_DATA, (route) =>
    route.fulfill({ json: { country_calling_codes: { 99: ['ZZ'] } }, headers: { 'access-control-allow-origin': '*' } }),
  );
  await page.goto('/');
  const country = page.locator('#login-sms select[name="prefix"]');
  await expect(country.locator('option')).toHaveText([
    '🇪🇸 Espanya (+34)',
    '🇦🇩 Andorra (+376)',
    '🇫🇷 França (+33)',
    '🇵🇹 Portugal (+351)',
    'No s’han pogut carregar més països',
  ]);
  await expect(country.locator('option:checked')).toHaveText('🇪🇸 Espanya (+34)');
  // The browser says why it refused the file, and nothing else went wrong
  expect(pageErrors.length).toBeGreaterThan(0);
  for (const error of pageErrors) expect(error).toContain('integrity');
  pageErrors.length = 0;
});

test('login: signing in while the other countries load drops the download', async ({ page, pageErrors }) => {
  await page.route(COUNTRY_DATA, () => {}); // never answered
  /** @type {string[]} */
  const dropped = [];
  page.on('requestfailed', (req) => dropped.push(`${new URL(req.url()).pathname} ${req.failure()?.errorText}`));
  await page.route('**/api/oauth/deviceNumber**', (route) => route.fulfill({ status: 200, body: '' }));
  await page.route('**/api/oauth/token**', (route) => route.fulfill({ json: SESSION }));
  await page.goto('/');
  await expect(page.locator('#login-sms option').last()).toHaveText('Carregant més països…');
  await page.getByLabel('Telèfon').fill('600000000');
  await page.getByRole('button', { name: 'Envia codi' }).click();
  await page.getByLabel('Codi rebut').fill('1234');
  await page.getByLabel('Codi rebut').press('Enter');
  await expect(page.locator('#login-view')).toBeHidden();
  await expect.poll(() => dropped).toEqual([expect.stringMatching(/metadata\.min\.json net::ERR_ABORTED$/)]);
  expect(pageErrors).toEqual([]);
});

test('signed in: the country data is never asked for', async ({ page }) => {
  /** @type {string[]} */
  const asked = [];
  page.on('request', (req) => req.url().includes('libphonenumber') && asked.push(req.url()));
  await signIn(page);
  await page.goto('/');
  await expect(page.locator('#login-view')).toBeHidden();
  await expect(page.locator('#history-btn')).toBeVisible();
  expect(asked).toEqual([]);
});

test('login by SMS: the code goes out as the password, and its field gives the browser no name to save it under', async ({
  page,
}) => {
  await page.route('**/api/oauth/deviceNumber**', (route) => route.fulfill({ status: 200, body: '' }));
  /** @type {string[]} */
  const bodies = [];
  await page.route('**/api/oauth/token**', (route) => {
    bodies.push(route.request().postData() || '');
    return route.fulfill({ status: 400, json: { error: 'invalid_grant' } });
  });
  await page.goto('/');
  await page.getByLabel('Telèfon').fill('600000000');
  await page.getByRole('button', { name: 'Envia codi' }).click();
  const code = page.getByLabel('Codi rebut');
  await expect(code).toBeVisible();
  await expect(code).toHaveAttribute('autocomplete', 'one-time-code');
  await expect(code).toHaveAttribute('inputmode', 'numeric');
  await expect(code).not.toHaveAttribute('name');
  await expect(code).not.toHaveAttribute('id');
  await code.fill('1234');
  await page.locator('#verify-sms-btn').click();
  await expect.poll(() => bodies.length).toBe(1);
  expect(bodies[0]).toContain('password=1234');
  expect(bodies[0]).toContain('username=');
});

test('login by SMS: Enter in the code field signs in instead of sending another SMS', async ({ page }) => {
  let smsSent = 0;
  await page.route('**/api/oauth/deviceNumber**', (route) => {
    smsSent += 1;
    return route.fulfill({ status: 200, body: '' });
  });
  /** @type {string[]} */
  const bodies = [];
  await page.route('**/api/oauth/token**', (route) => {
    bodies.push(route.request().postData() || '');
    return route.fulfill({ status: 400, json: { error: 'invalid_grant' } });
  });
  await page.goto('/');
  await page.getByLabel('Telèfon').fill('600000000');
  await page.getByLabel('Telèfon').press('Enter');
  const code = page.getByLabel('Codi rebut');
  await expect(code).toBeVisible();
  await code.fill('1234');
  await code.press('Enter');
  await expect.poll(() => bodies.length).toBe(1);
  expect(bodies[0]).toContain('password=1234');
  expect(smsSent).toBe(1);
});

test.describe('a copy built from a commit', () => {
  test.use({ version: '0123456789abcdef0123456789abcdef01234567' });

  test('the top bar links the short commit to GitHub', async ({ page }) => {
    await page.goto('/');
    const version = page.locator('#app-version');
    await expect(version).toHaveText('0123456');
    await expect(version).toHaveAttribute(
      'href',
      'https://github.com/sergimn/GreenWheel/commit/0123456789abcdef0123456789abcdef01234567',
    );
    await expect(version).toHaveAttribute('title', 'Versió 0123456789abcdef0123456789abcdef01234567');
  });
});

test('a PR preview on raw.githack shows the commit and the PR GitHub names', async ({ page, pageErrors }) => {
  const sha = 'fedcba9876543210fedcba9876543210fedcba98';
  /** @type {string[]} */
  const notFound = [];
  page.on('response', (r) => r.status() === 404 && notFound.push(new URL(r.url()).pathname));
  await page.goto(`https://raw.githack.com/sergimn/GreenWheel/${sha}/public/index.html`);
  const version = page.locator('#app-version');
  await expect(version).toHaveText('fedcba9-PR30');
  await expect(version).toHaveAttribute('href', `https://github.com/sergimn/GreenWheel/commit/${sha}`);
  // raw.githack has no version.js to serve, as on the real preview: the browser logs that one 404, and only it.
  expect(notFound).toEqual([`/sergimn/GreenWheel/${sha}/public/version.js`]);
  const loadErrors = pageErrors.filter((e) => e.startsWith('Failed to load resource') && e.includes('404'));
  expect(loadErrors).toHaveLength(1);
  pageErrors.splice(0, pageErrors.length, ...pageErrors.filter((e) => !loadErrors.includes(e)));
});

test('language picker: untranslated languages keep the Catalan texts', async ({ page }) => {
  await page.goto('/');
  await page.locator('#lang-select').selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('button', { name: 'Envia codi' })).toBeVisible();
  // The choice is remembered.
  await page.reload();
  await expect(page.locator('#lang-select')).toHaveValue('en');
});

test('signed in: choosing two addresses shows the prices', async ({ page }) => {
  await signIn(page);
  await page.goto('/');
  await expect(page.locator('#booking-view')).toBeVisible();
  await expect(page.locator('#map .leaflet-tile-pane')).toBeAttached();

  await page.locator('[name="origin"]').fill('Sants');
  await page.locator('[data-search="origin"]').click();
  await page.locator('[data-results="origin"] button', { hasText: 'Estació de Sants' }).click();
  await page.locator('[name="destination"]').fill('Glòries');
  await page.locator('[data-search="destination"]').click();
  await page.locator('[data-results="destination"] button', { hasText: 'Glòries' }).click();

  const service = page.locator('.service');
  await expect(service).toContainText('Taxi Eco');
  await expect(service).toContainText('11.65 – 14.55 €');
  await expect(service).toContainText('4 persones · 2 maletes · 3,95 km');
  await service.click();
  await expect(page.getByRole('button', { name: 'Reserva', exact: true })).toBeEnabled();
});

test('signed in: a profile with no name shows no greeting', async ({ page }) => {
  await signIn(page);
  await page.goto('/');
  await expect(page.locator('#booking-view')).toBeVisible();
  await expect(page.locator('#map-hint')).toBeVisible();
  await expect(page.locator('#greeting')).toBeHidden();
});

test.describe('a profile with a name', () => {
  // An invented name, with the surname in the same field as the API sends it.
  test.use({ profile: { id: 42, nom: ' Anna Puig ', cognoms: null } });

  test('signed in: the sidebar greets the user by first name, above the hint', async ({ page }) => {
    await signIn(page);
    await page.goto('/');
    const greeting = page.locator('#greeting');
    await expect(greeting).toHaveText('Hola Anna');
    await expect(page.locator('.sidebar > :first-child')).toHaveId('greeting');
    // Loaded once, then kept with the session.
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('gw-session') || '{}'));
    expect(saved.user?.nom).toBe(' Anna Puig ');
  });

  test('signed in: an expired token is refreshed and the greeting still shows', async ({ page }) => {
    await signIn(page);
    // Every request with the stored token answers 401 until the refresh, as for a session saved yesterday.
    await page.route('https://booking.taxiecologic.com/**', (route) => {
      const req = route.request();
      if (req.method() === 'POST' && new URL(req.url()).pathname === '/api/oauth/token') {
        return route.fulfill({
          json: { access_token: 'fresh-token', refresh_token: 'r2', token_type: 'bearer', userId: SESSION.userId },
        });
      }
      if (req.headers().authorization === `Bearer ${SESSION.access_token}`)
        return route.fulfill({ status: 401, json: {} });
      return route.fallback();
    });
    await page.goto('/');
    await expect(page.locator('#greeting')).toHaveText('Hola Anna');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('gw-session') || '{}'));
    expect(saved.access_token).toBe('fresh-token');
    expect(saved.user?.nom).toBe(' Anna Puig ');
  });

  test('signed in: signing out clears the greeting', async ({ page }) => {
    await signIn(page);
    await page.goto('/');
    await expect(page.locator('#greeting')).toHaveText('Hola Anna');
    await page.locator('#logout-btn').click();
    await expect(page.locator('#login-view')).toBeVisible();
    await expect(page.locator('#greeting')).toHaveText('');
  });
});

test('signed in: the history lists past trips and shows their details', async ({ page }) => {
  await signIn(page);
  await page.goto('/');
  await page.locator('#history-btn').click();
  await expect(page.locator('#history-view')).toBeVisible();
  const row = page.locator('.history-row');
  await expect(row).toContainText('Estació de Sants');
  await expect(row).toContainText('Finalitzat');
  await expect(row.locator('.status')).toHaveClass(/status-done/);
  await row.click();
  const detail = page.locator('#history-detail');
  await expect(detail).toContainText(`Reserva${API.detail.id}`);
  await expect(detail).toContainText('Preu final12,40 €');
  await expect(detail).toContainText('VehicleToyota · 1234ABC');
  await expect(detail).toContainText('PagamentEfectiu');
  await expect(page.locator('#trip-map .leaflet-overlay-pane path')).toHaveCount(4); // 2 lines, start and end;
  await expect(page.locator('.trip-legend')).toHaveText(
    'Línia verda: recorregut GPS real · discontínua: ruta prevista',
  );
});

test('signed in: a cancelled trip with no GPS shows no map or legend', async ({ page }) => {
  await signIn(page);
  await page.route('**/api/booking-rent/user/**', (route) =>
    route.fulfill({ json: { booking: [{ ...API.history.booking[0], estat: 6 }] } }),
  );
  await page.route(`**/api/booking/${API.detail.id}`, (route) =>
    route.fulfill({
      json: {
        id: API.detail.id,
        estat: 6,
        dataServei: '2026-11-30T10:00:00Z',
        origenAddress: 'Estació de Sants',
        destiAddress: 'Destino no facilitado',
        tracking: null,
        metodePagament: 0,
      },
    }),
  );
  await page.goto('/');
  await page.locator('#history-btn').click();
  const row = page.locator('.history-row');
  await expect(row.locator('.status')).toHaveText('Cancel·lat');
  await row.click();
  const detail = page.locator('#history-detail');
  await expect(detail).toContainText('EstatCancel·lat');
  await expect(detail.locator('.trip-legend')).toHaveCount(0);
  await expect(detail.locator('#trip-map')).toHaveCount(0);
  await expect(detail).not.toContainText('GPS');
});

test('signed in: a past trip with no destination, or only the city, shows only where it started', async ({ page }) => {
  await signIn(page);
  const trip = {
    id: 7020,
    estat: 6,
    dataServei: '2026-11-30T12:00:00.000Z',
    origenAddress: 'Plaça de les Glòries',
    origenX: '2.1870',
    origenY: '41.4036',
    destiAddress: 'Destino no facilitado',
  };
  // What a phone operator can type for no destination: placed at the city centre.
  const cityOnly = { ...trip, id: 7021, destiAddress: 'bcn, España', destiX: '2.1686', destiY: '41.3874' };
  await page.route('**/api/booking-rent/user/**', (route) => route.fulfill({ json: { booking: [trip, cityOnly] } }));
  await page.route(`**/api/booking/${trip.id}`, (route) => route.fulfill({ json: trip }));
  await page.goto('/');
  await page.locator('#history-btn').click();
  const routes = page.locator('.history-row .route');
  await expect(routes).toHaveText(['Plaça de les Glòries', 'Plaça de les Glòries']);
  const row = page.locator('.history-row').first();
  await row.click();
  const detail = page.locator('#history-detail');
  await expect(detail).toContainText(`Reserva${trip.id}`);
  await expect(detail).not.toContainText('Destino no facilitado');
  await expect(detail).not.toContainText('Destinació');
});

test('signed in: a failed poll keeps the last status and says how old it is', async ({ page, pageErrors }) => {
  // Paused, so only runFor moves time and the ages below are exact.
  await page.clock.install({ time: new Date('2026-12-01T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-12-01T10:00:01Z'));
  await signIn(page);
  await page.addInitScript(() => {
    localStorage.setItem('gw-active-booking', JSON.stringify({ id: '902', userId: 42 }));
  });
  const replies = ['ok', 'down', 'down', 'down', 'ok', 'ok'];
  let calls = 0;
  await page.route('**/api/booking/902', (route) => {
    const reply = replies[calls++] ?? 'ok';
    if (reply === 'down') return route.fulfill({ status: 503, json: { error: 'down' } });
    return route.fulfill({ json: { id: 902, estat: 2, marca: 'Toyota', matricula: '1234ABC' } });
  });
  const status = page.locator('#booking-status');
  const freshness = page.locator('#booking-freshness');
  try {
    await page.goto('/');
    await expect(status).toHaveText('Taxi assignat. Localitzant-lo… — Toyota · 1234ABC');
    await expect(freshness).toBeHidden();

    await page.clock.runFor(8000);
    await expect.poll(() => calls).toBe(2);
    await expect(status).toHaveText('Taxi assignat. Localitzant-lo… — Toyota · 1234ABC');
    await expect(freshness).toHaveText('Actualitzat fa 8 s');
    await page.clock.runFor(3000); // the age counts up between polls
    await expect(freshness).toHaveText('Actualitzat fa 11 s');

    // Backoff: the first error waits 8 s like a success, the second one 16 s.
    await page.clock.runFor(5000);
    await expect.poll(() => calls).toBe(3);
    await expect(freshness).toHaveText('Actualitzat fa 16 s');
    await page.clock.runFor(15_000);
    await page.waitForTimeout(300); // a request fired too early would arrive here
    expect(calls).toBe(3);
    await page.clock.runFor(1000);
    await expect.poll(() => calls).toBe(4);
    await expect(freshness).toHaveText('Actualitzat fa 32 s');
    await expect(status).toHaveText('Taxi assignat. Localitzant-lo… — Toyota · 1234ABC');

    // The network coming back polls at once, and a good reply hides the line.
    await page.evaluate(() => globalThis.dispatchEvent(new Event('online')));
    await expect.poll(() => calls).toBe(5);
    await expect(freshness).toBeHidden();

    // So does the tab becoming visible again.
    await page.evaluate(() => globalThis.document.dispatchEvent(new Event('visibilitychange')));
    await expect.poll(() => calls).toBe(6);
  } finally {
    // The browser logs each 503 response as a console error; only those are expected here.
    const expected = (/** @type {string} */ e) => e.includes('the server responded with a status of 503');
    pageErrors.splice(0, pageErrors.length, ...pageErrors.filter((e) => !expected(e)));
  }
});

// A booking left active by an earlier visit is picked up and tracked. The answers to its polls are
// changed between ticks, and the page clock skips the 8 s waits.
test('live booking: phases, steps and screen-reader announcements', async ({ page }) => {
  const id = 777;
  let live = { id, estat: 1, origenX: '2.1404', origenY: '41.3790', origenAddress: 'Estació de Sants' };
  await page.clock.install();
  await signIn(page);
  await page.addInitScript(
    (active) => {
      localStorage.setItem('gw-active-booking', JSON.stringify(active));
    },
    { id: String(id), userId: SESSION.userId },
  );
  await page.route(`**/api/booking/${id}`, (route) => route.fulfill({ json: live }));
  await page.goto('/');

  const status = page.locator('#booking-status');
  const steps = page.getByRole('list', { name: 'Progrés de la reserva' });
  await expect(status).toHaveText('Cercant un taxi');
  await expect(steps.locator('[aria-current="step"]')).toHaveText('Cercant');
  await expect(page.locator('#booking-announce')).toHaveText('Cercant un taxi');

  // Assigned, and the taxi's last point is about 20 m from the pickup.
  live = {
    ...live,
    estat: 2,
    dataAssignacio: '2026-12-01T10:00:00Z',
    marca: 'Toyota',
    matricula: '1234ABC',
    tracking: 'LINESTRING(2.1392 41.3784,2.1402 41.3789)',
  };
  await page.clock.runFor(8000);
  await expect(status).toHaveText('El taxi està arribant — Toyota · 1234ABC');
  await expect(steps.locator('[aria-current="step"]')).toHaveText('Assignat');
  await expect(steps.locator('li.done')).toHaveText(['Cercant']);
  await expect(page.locator('#booking-alert')).toHaveText('El taxi està arribant — Toyota · 1234ABC');
  await expect(page.locator('.car-icon')).toBeVisible();

  live = { ...live, estat: 5 };
  await page.clock.runFor(8000);
  await expect(status).toHaveText('Trajecte finalitzat — Toyota · 1234ABC');
  await expect(steps.locator('li.done')).toHaveCount(5);
  await expect(steps.locator('[aria-current="step"]')).toHaveCount(0);
  await expect(page.locator('#cancel-btn')).toBeHidden();
});

test('live booking: no taxi assigned', async ({ page }) => {
  const id = 778;
  let live = { id, estat: 1 };
  await page.clock.install();
  await signIn(page);
  await page.addInitScript(
    (active) => {
      localStorage.setItem('gw-active-booking', JSON.stringify(active));
    },
    { id: String(id), userId: SESSION.userId },
  );
  await page.route(`**/api/booking/${id}`, (route) => route.fulfill({ json: live }));
  await page.goto('/');
  await expect(page.locator('#booking-status')).toHaveText('Cercant un taxi');

  // What the API sent when no taxi was free: status 6, never assigned, no reason.
  live = { id, estat: 6, dataAssignacio: null, motiuCancelacio: null };
  await page.clock.runFor(8000);
  const text = "No s'ha assignat cap taxi";
  await expect(page.locator('#booking-status')).toHaveText(text);
  await expect(page.locator('#booking-alert')).toHaveText(
    `${text}. La reserva ${id} es va cancel·lar sense cap taxi assignat.`,
  );
  await expect(page.locator('#trip-steps')).toBeHidden();
  await expect(page.locator('#estimate-btn')).toBeVisible();
});

/** Starts the page tracking booking `id`, whose polls are answered by `answer()`. */
async function trackBooking(page, id, answer) {
  await page.clock.install();
  await signIn(page);
  await page.addInitScript(
    (active) => {
      localStorage.setItem('gw-active-booking', JSON.stringify(active));
    },
    { id: String(id), userId: SESSION.userId },
  );
  await page.route(`**/api/booking/${id}`, (route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: answer() }) : route.fallback(),
  );
  await page.goto('/');
}

test('live booking: an unchanged status is announced once, not on every poll', async ({ page }) => {
  await trackBooking(page, 779, () => ({ id: 779, estat: 1 }));
  await expect(page.locator('#booking-status')).toHaveText('Cercant un taxi');
  // Runs in the page: records every text that appears in either live region.
  await page.evaluate(() => {
    const page = globalThis;
    page.announced = [];
    const regions = ['#booking-announce', '#booking-alert'].map((s) => page.document.querySelector(s));
    const seen = new page.MutationObserver(() => {
      for (const r of regions) if (r.textContent) page.announced.push(r.textContent);
    });
    for (const r of regions) seen.observe(r, { childList: true, characterData: true, subtree: true });
  });
  await page.clock.runFor(8000);
  await page.clock.runFor(8000);
  await expect(page.locator('#booking-status')).toHaveText('Cercant un taxi');
  expect(await page.evaluate(() => globalThis.announced)).toEqual([]);
  // And the earlier announcement has been emptied, so it can't be read out again later.
  await expect(page.locator('#booking-announce')).toHaveText('');
});

test('live booking: signing out leaves nothing of the trip for screen readers', async ({ page }) => {
  await trackBooking(page, 780, () => ({ id: 780, estat: 3, marca: 'Toyota', matricula: '1234ABC' }));
  await expect(page.locator('#booking-alert')).toHaveText('El taxi és a la porta — Toyota · 1234ABC');
  await page.locator('#logout-btn').click();
  await expect(page.locator('#login-view')).toBeVisible();
  await expect(page.locator('#booking-alert')).toHaveText('');
  await expect(page.locator('#booking-announce')).toHaveText('');
  await expect(page.locator('#booking-status')).toHaveText('');
  await expect(page.locator('#trip-steps')).toBeHidden();
});

test('live booking: cancelling from this page says so once, and no poll shows it as "no taxi"', async ({ page }) => {
  let cancelled = false;
  let polls = 0;
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  await trackBooking(page, 781, () => {
    polls++;
    return { id: 781, estat: cancelled ? 6 : 1 };
  });
  await page.route('**/api/booking/781/cancel**', async (route) => {
    cancelled = true; // the server has cancelled it: polls now answer status 6
    await held;
    await route.fulfill({ json: {} });
  });
  await expect(page.locator('#booking-status')).toHaveText('Cercant un taxi');
  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('#cancel-btn').click();
  await expect.poll(() => cancelled).toBe(true);

  // Polls would answer status 6 now, and show "no taxi". None is sent while the cancel is out, not
  // even when the network comes back.
  const sent = polls;
  await page.clock.runFor(16000);
  await page.evaluate(() => globalThis.dispatchEvent(new Event('online')));
  await page.waitForTimeout(300); // a poll sent anyway would arrive here
  expect(polls).toBe(sent);
  await expect(page.locator('#booking-status')).toHaveText('Cercant un taxi');
  await expect(page.locator('#booking-alert')).toHaveText('');

  release();
  await expect(page.locator('#booking-status')).toHaveText('Reserva cancel·lada.');
  await expect(page.locator('#booking-alert')).toHaveText('Reserva cancel·lada.');
  await expect(page.locator('#trip-steps')).toBeHidden();
  await expect(page.locator('#cancel-btn')).toBeHidden();
  // Tracking has stopped: a later poll can't turn it into "no taxi".
  await page.clock.runFor(16000);
  await expect(page.locator('#booking-status')).toHaveText('Reserva cancel·lada.');
});

test('live booking: a failed cancel goes back to following the booking', async ({ page, pageErrors }) => {
  let atDoor = false;
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  const car = { marca: 'Toyota', matricula: '1234ABC' };
  await trackBooking(page, 783, () => ({ id: 783, estat: atDoor ? 3 : 2, ...car }));
  await page.route('**/api/booking/783/cancel**', async (route) => {
    atDoor = true; // the taxi reaches the door while the cancel is out
    await held;
    await route.fulfill({ status: 500, json: { error: 'down' } });
  });
  const status = page.locator('#booking-status');
  try {
    await expect(status).toHaveText('Taxi assignat. Localitzant-lo… — Toyota · 1234ABC');
    page.once('dialog', (dialog) => dialog.accept());
    await page.locator('#cancel-btn').click();
    await expect.poll(() => atDoor).toBe(true);
    await page.clock.runFor(8000);
    await expect(status).toHaveText('Taxi assignat. Localitzant-lo… — Toyota · 1234ABC');

    // The cancel fails: a poll goes out at once and shows what changed meanwhile.
    release();
    await expect(page.locator('#booking-error')).toContainText("No s'ha pogut cancel·lar");
    await expect(status).toHaveText('El taxi és a la porta — Toyota · 1234ABC');
    await expect(page.locator('#booking-alert')).toHaveText('El taxi és a la porta — Toyota · 1234ABC');
    await expect(page.locator('#booking-freshness')).toBeHidden();
    await expect(page.locator('#cancel-btn')).toBeVisible();
  } finally {
    // The browser logs the 500 response as a console error; only that one is expected here.
    const expected = (/** @type {string} */ e) => e.includes('the server responded with a status of 500');
    pageErrors.splice(0, pageErrors.length, ...pageErrors.filter((e) => !expected(e)));
  }
});

test('live booking: a cancel that answers after signing out changes nothing on screen', async ({ page }) => {
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  let reached = false;
  await trackBooking(page, 782, () => ({ id: 782, estat: 1 }));
  await page.route('**/api/booking/782/cancel**', async (route) => {
    reached = true;
    await held;
    await route.fulfill({ json: {} });
  });
  await expect(page.locator('#booking-status')).toHaveText('Cercant un taxi');
  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('#cancel-btn').click();
  await expect.poll(() => reached).toBe(true);
  await page.locator('#logout-btn').click();
  await expect(page.locator('#login-view')).toBeVisible();

  release();
  await expect.poll(() => page.evaluate(() => globalThis.localStorage.getItem('gw-active-booking'))).toBe(null);
  await expect(page.locator('#booking-status')).toHaveText('');
  await expect(page.locator('#booking-alert')).toHaveText('');
});

// A stand-in for the browser's Notification API that records every permission request and alert.
// With android: true it behaves like Chrome on Android: `new Notification()` throws, and only a
// service worker's registration.showNotification() shows anything.
async function stubNotifications(page, permission = 'default', { android = false } = {}) {
  await page.addInitScript(
    ({ initial, android }) => {
      window.__alerts = { requests: 0, shown: [], options: [], workers: [] };
      class FakeNotification {
        static permission = initial;
        static async requestPermission() {
          window.__alerts.requests++;
          FakeNotification.permission = 'granted';
          return 'granted';
        }
        constructor(title) {
          if (android) throw new TypeError('Illegal constructor. Use ServiceWorkerRegistration.showNotification()');
          window.__alerts.shown.push(title);
        }
      }
      window.Notification = FakeNotification;
      if (!android) return;
      // Registered at once, active only a moment later, like a worker that is still installing.
      const registration = {
        active: null,
        async showNotification(title, options) {
          if (!registration.active) throw new TypeError('No active registration');
          window.__alerts.shown.push(title);
          window.__alerts.options.push(options);
        },
      };
      let registered = false;
      let activate;
      const ready = new Promise((resolve) => (activate = resolve));
      Object.defineProperty(navigator, 'serviceWorker', {
        value: {
          ready,
          async register(url) {
            window.__alerts.workers.push(url);
            registered = true;
            queueMicrotask(() => {
              registration.active = {};
              activate(registration);
            });
            return registration;
          },
          async getRegistration() {
            return registered ? registration : undefined;
          },
        },
      });
    },
    { initial: permission, android },
  );
}

test('alerts: opt-in only, from the Avisos button, never asked on load', async ({ page }) => {
  await stubNotifications(page);
  await signIn(page);
  await page.goto('/');
  const btn = page.getByRole('button', { name: 'Avisos' });
  await expect(btn).toBeVisible();
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => window.__alerts.requests)).toBe(0);

  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => window.__alerts.requests)).toBe(1);

  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => window.__alerts.requests)).toBe(1);
});

test('alerts: signed out, there is no Avisos button', async ({ page }) => {
  await stubNotifications(page);
  await page.goto('/');
  await expect(page.locator('#login-view')).toBeVisible();
  await expect(page.locator('#alerts-btn')).toBeHidden();
});

test('live booking: the tab title follows the trip, and a hidden tab gets alerts only when turned on', async ({
  page,
}) => {
  const id = 779;
  let live = { id, estat: 1 };
  await page.clock.install();
  await stubNotifications(page, 'granted');
  await signIn(page);
  await page.addInitScript(
    (active) => {
      localStorage.setItem('gw-active-booking', JSON.stringify(active));
      localStorage.setItem('gw-alerts', 'on');
      Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' });
    },
    { id: String(id), userId: SESSION.userId },
  );
  await page.route(`**/api/booking/${id}`, (route) => route.fulfill({ json: live }));
  await page.goto('/');
  await expect(page).toHaveTitle('Cercant taxi · Green Wheel');

  live = { id, estat: 2, dataAssignacio: '2026-12-01T10:02:41Z' };
  await page.clock.runFor(8000);
  await expect(page).toHaveTitle('Taxi assignat · Green Wheel');
  live = { ...live, estat: 3 };
  await page.clock.runFor(8000);
  await expect(page).toHaveTitle('A la porta · Green Wheel');
  expect(await page.evaluate(() => window.__alerts.shown)).toEqual(['Taxi assignat', 'El taxi és a la porta']);
  expect(await page.evaluate(() => window.__alerts.requests)).toBe(0);
});

test('live booking: a finished trip shows its summary and keeps the trail', async ({ page }) => {
  const id = 780;
  let live = {
    id,
    estat: 4,
    destiAddress: 'Plaça de les Glòries',
    destiX: '2.1870',
    destiY: '41.4036',
    tracking: 'LINESTRING(2.1404 41.3790, 2.1600 41.3900)',
  };
  await page.clock.install();
  await signIn(page);
  await page.addInitScript(
    (active) => {
      localStorage.setItem('gw-active-booking', JSON.stringify(active));
    },
    { id: String(id), userId: SESSION.userId },
  );
  await page.route(`**/api/booking/${id}`, (route) => route.fulfill({ json: live }));
  await page.goto('/');
  await expect(page.locator('#booking-status')).not.toBeEmpty();

  live = {
    ...live,
    estat: 5,
    import: 12.95,
    importEstimatMin: 11.7,
    importEstimatMax: 14.6,
    metodePagament: 0,
    realDistance: '4.1',
    realDuration: '00:18:49',
    tracking: 'LINESTRING(2.1404 41.3790, 2.1600 41.3900, 2.1870 41.4036)',
  };
  await page.clock.runFor(8000);
  const summary = page.getByRole('region', { name: 'Viatge acabat' });
  await expect(summary).toBeVisible();
  await expect(summary).toContainText('Preu final 12,95 €');
  await expect(summary).toContainText("dins l'estimació 11,70 – 14,60 €");
  await expect(summary).toContainText('En efectiu al taxista');
  await expect(summary).toContainText('4,10 km');
  await expect(summary).toContainText('19 min des que el taxi va arribar');
  await expect(summary).toContainText(`Reserva ${id}`);
  await expect(page).toHaveTitle('Viatge acabat · Green Wheel');
  await expect(page.locator('#map .leaflet-overlay-pane path')).toHaveCount(1); // the trail stays

  await summary.getByRole('button', { name: 'Tanca' }).click();
  await expect(summary).toBeHidden();
  await expect(page.locator('[name="origin"]')).toBeFocused();
  await expect(page.locator('#map .leaflet-overlay-pane path')).toHaveCount(0);
  await expect(page).toHaveTitle('Green Wheel · Taxi');
});

test('alerts on Android: the service worker is set up only from the Avisos button, and shows the alerts', async ({
  page,
}) => {
  const id = 782;
  let live = { id, estat: 1 };
  await page.clock.install();
  await stubNotifications(page, 'default', { android: true });
  await signIn(page);
  await page.addInitScript((active) => localStorage.setItem('gw-active-booking', JSON.stringify(active)), {
    id: String(id),
    userId: SESSION.userId,
  });
  await page.route(`**/api/booking/${id}`, (route) => route.fulfill({ json: live }));
  await page.goto('/');
  await expect(page).toHaveTitle('Cercant taxi · Green Wheel');
  expect(await page.evaluate(() => window.__alerts.workers)).toEqual([]); // nothing before the press

  await page.getByRole('button', { name: 'Avisos' }).click();
  await expect(page.getByRole('button', { name: 'Avisos' })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => window.__alerts.workers)).toEqual(['sw.js']);

  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' });
  });
  live = { id, estat: 2, dataAssignacio: '2026-12-01T10:02:41Z' };
  await page.clock.runFor(8000);
  await expect(page).toHaveTitle('Taxi assignat · Green Wheel');
  await expect.poll(() => page.evaluate(() => window.__alerts.shown)).toEqual(['Taxi assignat']);
  const [options] = await page.evaluate(() => window.__alerts.options);
  expect(options).toMatchObject({ tag: 'gw-trip', renotify: true });
});

test('alerts on Android: turned on in an earlier visit, the worker is set up again without asking', async ({
  page,
}) => {
  await stubNotifications(page, 'granted', { android: true });
  await signIn(page);
  await page.addInitScript(() => localStorage.setItem('gw-alerts', 'on'));
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Avisos' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => page.evaluate(() => window.__alerts.workers)).toEqual(['sw.js']);
  expect(await page.evaluate(() => window.__alerts.requests)).toBe(0);
});

test('alerts on Android: never turned on, no worker is set up', async ({ page }) => {
  await stubNotifications(page, 'granted', { android: true }); // allowed in the browser, Avisos never pressed
  await signIn(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Avisos' })).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => window.__alerts.workers)).toEqual([]);
});

test('live booking: with alerts off, a hidden tab gets no notification', async ({ page }) => {
  const id = 781;
  let live = { id, estat: 1 };
  await page.clock.install();
  await stubNotifications(page, 'granted'); // allowed once, but the passenger turned Avisos off
  await signIn(page);
  await page.addInitScript(
    (active) => {
      localStorage.setItem('gw-active-booking', JSON.stringify(active));
      Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' });
    },
    { id: String(id), userId: SESSION.userId },
  );
  await page.route(`**/api/booking/${id}`, (route) => route.fulfill({ json: live }));
  await page.goto('/');
  await expect(page).toHaveTitle('Cercant taxi · Green Wheel');
  live = { id, estat: 3, dataAssignacio: '2026-12-01T10:02:41Z' };
  await page.clock.runFor(8000);
  await expect(page).toHaveTitle('A la porta · Green Wheel'); // the title still follows the trip
  expect(await page.evaluate(() => window.__alerts.shown)).toEqual([]);
});

test('alerts: blocked in the browser, pressing Avisos says so on the page', async ({ page }) => {
  await stubNotifications(page, 'denied');
  await signIn(page);
  await page.goto('/');
  await expect(page.locator('#alerts-note')).toBeEmpty();
  await page.locator('#history-btn').click(); // the note shows on every screen, not only booking
  await page.getByRole('button', { name: 'Avisos' }).click();
  await expect(page.locator('#alerts-note')).toContainText('El navegador bloqueja els avisos');
  await expect(page.getByRole('button', { name: 'Avisos' })).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => window.__alerts.requests)).toBe(0);
});

test('signed in: an assigned taxi shows its car and how far it is', async ({ page }) => {
  await signIn(page);
  await resumeBooking(page, API.active.id);
  await page.goto('/');
  const card = page.getByRole('region', { name: 'El teu taxi' });
  await expect(card.locator('.plate')).toHaveText('1234 BCD');
  await expect(card).toContainText('Marca Model');
  await expect(card).toContainText('2 min 41 s després de reservar');
  await expect(page.locator('#booking-status')).toHaveText('El taxi és de camí — Marca Model · 1234BCD');
  // Seen for the first time on this page, so the position's age is a lower bound.
  await expect(page.locator('#approach-status')).toHaveText(/^A uns 100 m · Posició de fa 10 s o més$/);
  await expect(page.locator('.car-icon')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Centra el taxi' })).toBeVisible();
});

test('live booking: the map follows the taxi until the user moves it, and dims an old position', async ({ page }) => {
  let live = { ...API.active };
  await page.clock.install();
  await signIn(page);
  await resumeBooking(page, live.id);
  let failing = false;
  await page.route(`**/api/booking/${live.id}`, (route) =>
    failing ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: live }),
  );
  await page.goto('/');
  const line = page.locator('#approach-status');
  await expect(line).toHaveText('A uns 100 m · Posició de fa 10 s o més');
  const taxiInView = async () => {
    const car = await page.locator('.car-icon').boundingBox();
    const map = await page.locator('#map').boundingBox();
    return Boolean(car && map && car.x >= map.x && car.x + car.width <= map.x + map.width && car.y >= map.y);
  };
  expect(await taxiInView()).toBe(true);

  // The user drags the map away; a new point doesn't pull it back.
  const map = page.locator('#map');
  const box = await map.boundingBox();
  await page.mouse.move(box.x + 200, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 200 + 1500, box.y + 200, { steps: 10 });
  await page.mouse.up();
  live = { ...live, tracking: `${live.tracking.slice(0, -1)}, 2.1410 41.3797)` };
  await page.clock.runFor(8000);
  await expect(line).toHaveText('A uns 100 m · Posició actualitzada ara');
  expect(await taxiInView()).toBe(false);

  await page.getByRole('button', { name: 'Centra el taxi' }).click();
  expect(await taxiInView()).toBe(true);

  // The API stops answering for 90 s: the last position keeps ageing and the taxi is dimmed.
  failing = true;
  await page.clock.runFor(96_000);
  await expect(line).toHaveText('A uns 100 m · Posició de fa ~2 min');
  await expect(page.locator('.car-icon')).toHaveClass(/stale/);
});

/** Picks Sants → Glòries. @param {import('@playwright/test').Page} page */
async function chooseTrip(page) {
  await page.locator('[name="origin"]').fill('Sants');
  await page.locator('[data-search="origin"]').click();
  await page.locator('[data-results="origin"] button', { hasText: 'Estació de Sants' }).click();
  await page.locator('[name="destination"]').fill('Glòries');
  await page.locator('[data-search="destination"]').click();
  await page.locator('[data-results="destination"] button', { hasText: 'Glòries' }).click();
}

/** Presses Confirma i reserva in the popup that Reserva and Torna-ho a provar open. */
async function confirmBooking(page) {
  const popup = page.getByRole('dialog', { name: 'Confirma la reserva' });
  await popup.getByRole('button', { name: 'Confirma i reserva' }).click();
  await expect(popup).toBeHidden();
}

test.describe('a taxi booked by phone', () => {
  test.use({ activeBookings: [activeEntry(API.phoneBooking)] });

  test('is offered on load, and following it rebuilds the trip with the operator note', async ({ page }) => {
    await signIn(page);
    await page.goto('/');
    const offer = page.locator('#active-bookings .active-booking');
    await expect(offer).toContainText('Tens un taxi en curs: Sagrada Família, Barcelona → sense destinació');
    await offer.getByRole('button', { name: 'Segueix-lo' }).click();

    await expect(page.locator('#active-bookings')).toBeHidden();
    const trip = page.locator('#current-trip');
    await expect(trip).toContainText(`Reserva ${API.phoneBooking.id}`);
    // "bcn, España" is what the operator typed for no destination.
    await expect(trip).toContainText('Sagrada Família, Barcelona → sense destinació');
    // Priced to the city centre, a point the passenger never gave: no estimate.
    await expect(trip).not.toContainText('Preu estimat');
    // No taxi yet: the note is open, as written.
    const note = trip.locator('details.operator-note');
    await expect(note).toHaveAttribute('open', '');
    await expect(note.locator('summary')).toHaveText('Nota de la central (en fer la reserva)');
    await expect(note.locator('p')).toHaveText('AVISAT DE RETARD DE 15 MINUTS');
    await expect(page.locator('#booking-status')).toHaveText('Cercant un taxi');
    await expect(page.locator('[name="origin"]')).toHaveValue('Sagrada Família, Barcelona');
    // An origin marker, but no destination marker and no route to the city centre.
    await expect(page.locator('#map .leaflet-marker-icon')).toHaveCount(1);
    await expect(page.locator('#map .leaflet-overlay-pane path')).toHaveCount(0);
    await expect(page.locator('#cancel-btn')).toBeVisible();
  });

  test('is offered when the trip on screen ends, and following it closes that trip summary', async ({ page }) => {
    const id = 790;
    let live = { id, estat: 4, tracking: 'LINESTRING(2.1404 41.3790, 2.1600 41.3900)' };
    await page.clock.install();
    await signInTracking(page, id);
    await page.route(`**/api/booking/${id}`, (route) => route.fulfill({ json: live }));
    await page.goto('/');
    await expect(page.locator('.car-icon')).toHaveCount(1);
    // While a trip is followed, the other active booking is not offered.
    await expect(page.locator('#active-bookings')).toBeHidden();

    live = { ...live, estat: 5, import: 12.95, tracking: 'LINESTRING(2.1404 41.3790, 2.1600 41.3900, 2.1870 41.4036)' };
    await page.clock.runFor(8000);
    const summary = page.getByRole('region', { name: 'Viatge acabat' });
    await expect(summary).toBeVisible();
    const offer = page.locator('#active-bookings .active-booking');
    await offer.getByRole('button', { name: 'Segueix-lo' }).click();

    await expect(summary).toBeHidden();
    await expect(page.locator('#current-trip')).toContainText(`Reserva ${API.phoneBooking.id}`);
    // No taxi yet for the new booking: the old one's car and trail are gone.
    await expect(page.locator('.car-icon')).toHaveCount(0);
    await expect(page.locator('#map .leaflet-overlay-pane path')).toHaveCount(0);
    await expect(page.locator('#booking-status')).toHaveText('Cercant un taxi');
  });

  test('stops a second booking', async ({ page }) => {
    await signIn(page);
    await page.goto('/');
    await expect(page.locator('#active-bookings .active-booking')).toBeVisible();
    await chooseTrip(page);
    await page.locator('.service').click();
    await page.getByRole('button', { name: 'Reserva', exact: true }).click();
    await confirmBooking(page);
    await expect(page.locator('#booking-error')).toHaveText(
      "Ja tens un taxi en curs. Segueix-lo o cancel·la'l abans de demanar-ne un altre.",
    );
    await expect(page.getByRole('button', { name: 'Reserva', exact: true })).toBeEnabled();
    // No POST /booking: it would show up as an unexpected request.
  });
});

test.describe('after a reload', () => {
  test.use({ activeBookings: [activeEntry(API.assignedBooking)] });

  test('the tracked trip comes back on screen, with the note folded once a taxi is assigned', async ({ page }) => {
    await signInTracking(page, API.assignedBooking.id);
    await page.goto('/');
    const trip = page.locator('#current-trip');
    await expect(trip).toContainText(`Reserva ${API.assignedBooking.id}`);
    await expect(trip).toContainText('Estació de Sants → Plaça de les Glòries');
    await expect(page.locator('#booking-status')).toHaveText('Taxi assignat. Localitzant-lo… — Toyota · 1234ABC');
    const note = trip.locator('details.operator-note');
    await expect(note).not.toHaveAttribute('open', '');
    await note.locator('summary').click();
    await expect(note.locator('p')).toHaveText('AVISAT DE RETARD DE 15 MINUTS');
    // The booking being followed is not offered again.
    await expect(page.locator('#active-bookings')).toBeHidden();
    await expect(page.locator('#map .leaflet-marker-icon')).toHaveCount(2);
    await expect(page.locator('#map .leaflet-overlay-pane path')).toHaveCount(1); // the planned route
    await expect(page.locator('[name="destination"]')).toBeDisabled();
  });
});

// The trip chooseTrip() picks, as the API sends it back in a booking: public places only.
const SANTS_TO_GLORIES = {
  origenAddress: 'Estació de Sants',
  origenX: '2.1404',
  origenY: '41.3790',
  destiAddress: 'Plaça de les Glòries',
  destiX: '2.1870',
  destiY: '41.4036',
};

test('booking: the search timer runs, and a search with no taxi offers to book again', async ({ page }) => {
  const start = new Date('2026-12-02T16:00:00Z');
  await page.clock.install({ time: start });
  await signIn(page);
  // Invented booking: no names, phones or real coordinates.
  const booking = {
    id: 7001,
    estat: 1,
    dataCreacio: start.toISOString(),
    import: 0,
    dataAssignacio: null,
    ...SANTS_TO_GLORIES,
  };
  const posts = [];
  await page.route('**/api/booking', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    posts.push(route.request().postDataJSON());
    return route.fulfill({ json: { serviceId: booking.id, payment3ds2: false } });
  });
  await page.route(`**/api/booking/${booking.id}`, (route) => route.fulfill({ json: booking }));
  await page.goto('/');

  await page.locator('[name="origin"]').fill('Sants');
  await page.locator('[data-search="origin"]').click();
  await page.locator('[data-results="origin"] button', { hasText: 'Estació de Sants' }).click();
  await page.locator('[name="destination"]').fill('Glòries');
  await page.locator('[data-search="destination"]').click();
  await page.locator('[data-results="destination"] button', { hasText: 'Glòries' }).click();
  await page.locator('.service').click();
  await page.getByRole('button', { name: 'Reserva', exact: true }).click();
  await confirmBooking(page);

  const wait = page.locator('#trip-wait');
  await expect(page.locator('#booking-status')).toHaveText('Cercant un taxi');
  await expect(wait).toContainText('Temps de cerca: 0:0');
  await expect(wait).toContainText('Normalment triga uns 3 minuts');
  await page.clock.runFor(125_000);
  await expect(page.locator('#wait-time')).toHaveText(/Temps de cerca: 2:0\d/);
  await page.clock.runFor(60_000);
  await expect(wait).toContainText('Està trigant més del normal');

  // Cancelled 3 min 25 s after it was made, with no taxi assigned and nothing charged.
  Object.assign(booking, { estat: 6, dataCancelacio: new Date(+start + 205_000).toISOString() });
  await page.clock.runFor(8_000);
  const noTaxi = page.locator('#no-taxi');
  await expect(noTaxi).toBeVisible();
  await expect(page.locator('#booking-status')).toHaveText("No s'ha assignat cap taxi");
  await expect(page.locator('#booking-alert')).toHaveText(
    "No s'ha assignat cap taxi. La reserva 7001 es va cancel·lar després de 3:25 de cerca. Import: 0 €.",
  );
  await expect(noTaxi).toHaveText('La reserva 7001 es va cancel·lar després de 3:25 de cerca. Import: 0 €.');
  await expect(wait).toBeHidden();

  // The same trip, newly priced, with the same service chosen: the popup, then Confirma, book it again.
  await expect(page.locator('.service.selected')).toContainText('Taxi Eco');
  await expect(page).toHaveTitle('Cap taxi · Green Wheel');
  const retry = page.getByRole('button', { name: 'Torna-ho a provar' });
  await expect(retry).toBeEnabled();
  // A language change keeps the label (the other languages fall back to Catalan).
  await page.locator('#lang-select').selectOption('en');
  await expect(retry).toBeVisible();
  Object.assign(booking, { estat: 1, dataCancelacio: null });
  await retry.click();
  await confirmBooking(page);
  await expect(noTaxi).toBeHidden();
  await expect(wait).toBeVisible();
  expect(posts).toHaveLength(2);
  expect(posts[1].type).toBe(posts[0].type);
  expect(posts[1].recorregut).toBe(posts[0].recorregut);
});

test('live booking: a cancel sent before a reload is not shown as no taxi', async ({ page }) => {
  const id = 790;
  await page.clock.install();
  await signIn(page);
  await page.addInitScript(
    (active) => {
      localStorage.setItem('gw-active-booking', JSON.stringify(active));
    },
    { id: String(id), userId: SESSION.userId, cancelRequested: true },
  );
  await page.route(`**/api/booking/${id}`, (route) => route.fulfill({ json: { id, estat: 6, dataAssignacio: null } }));
  await page.goto('/');
  await expect(page.locator('#booking-status')).toHaveText('Reserva cancel·lada.');
  await expect(page.locator('#no-taxi')).toBeHidden();
  await expect(page).not.toHaveTitle(/Cap taxi/);
});

test('live booking: after a refused cancel, a real no-taxi is shown as no taxi', async ({ page }) => {
  let estat = 1;
  await trackBooking(page, 791, () => ({ id: 791, estat, dataAssignacio: null, import: 0 }));
  await page.route('**/api/booking/791/cancel**', (route) => route.fulfill({ status: 409, json: {} }));
  await expect(page.locator('#booking-status')).toHaveText('Cercant un taxi');
  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('#cancel-btn').click();
  await expect(page.locator('#booking-error')).toContainText("No s'ha pogut cancel·lar");
  expect(JSON.parse(await page.evaluate(() => localStorage.getItem('gw-active-booking'))).cancelRequested).toBe(false);

  estat = 6; // the server then gives up: no taxi was free
  await page.clock.runFor(8000);
  await expect(page.locator('#booking-status')).toHaveText("No s'ha assignat cap taxi");
  await expect(page.locator('#no-taxi')).toBeVisible();
});

test('live booking: after a card payment, the search time starts when the search does', async ({ page }) => {
  const made = new Date('2026-12-02T16:00:00Z');
  let estat = 0.5; // waiting for the passenger to confirm the payment
  await trackBooking(page, 792, () => ({ id: 792, estat, dataCreacio: made.toISOString() }));
  await page.clock.setSystemTime(new Date(+made + 300_000)); // paid 5 minutes later
  await expect(page.locator('#trip-wait')).toBeHidden();
  estat = 1;
  await page.clock.runFor(8000);
  await expect(page.locator('#wait-time')).toHaveText(/Temps de cerca: 0:0\d/);
  await page.clock.runFor(8000);
  await expect(page.locator('#wait-time')).toHaveText(/Temps de cerca: 0:1\d/);
  await expect(page.locator('#wait-hint')).toHaveText(/Normalment triga/);
});

test('booking: following another booking after a no-taxi clears that result and its prices', async ({ page }) => {
  await page.clock.install();
  await signIn(page);
  const mine = { id: 7002, estat: 1, import: 0, dataAssignacio: null, ...SANTS_TO_GLORIES };
  // A phone booking without coordinates, as some arrive.
  const phone = { id: 7003, estat: 1, origenAddress: 'Estació de Sants', destiAddress: 'Destino no facilitado' };
  let active = [];
  await page.route(`**/api/booking/user/${SESSION.userId}/active`, (route) => route.fulfill({ json: active }));
  await page.route('**/api/booking', (route) =>
    route.request().method() === 'POST' ? route.fulfill({ json: { serviceId: mine.id } }) : route.fallback(),
  );
  await page.route(`**/api/booking/${mine.id}`, (route) => route.fulfill({ json: mine }));
  await page.route(`**/api/booking/${phone.id}`, (route) => route.fulfill({ json: phone }));
  await page.goto('/');
  await chooseTrip(page);
  await page.locator('.service').click();
  await page.getByRole('button', { name: 'Reserva', exact: true }).click();
  await confirmBooking(page);
  await expect(page.locator('#booking-status')).toHaveText('Cercant un taxi');

  mine.estat = 6;
  active = [activeEntry(phone)];
  await page.clock.runFor(8000);
  await expect(page.locator('#no-taxi')).toBeVisible();
  await expect(page.locator('.service.selected')).toBeVisible();
  await page.locator('#active-bookings .active-booking').getByRole('button', { name: 'Segueix-lo' }).click();

  await expect(page.locator('#booking-status')).toHaveText('Cercant un taxi');
  await expect(page.locator('#no-taxi')).toBeHidden();
  await expect(page.locator('.service')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Torna-ho a provar' })).toHaveCount(0);
});

test('live booking: a cancel sent from another tab is not shown as no taxi here', async ({ page }) => {
  let estat = 1;
  await trackBooking(page, 793, () => ({ id: 793, estat, dataAssignacio: null, import: 0 }));
  await expect(page.locator('#booking-status')).toHaveText('Cercant un taxi');
  // What the other tab's cancel writes, and the storage event this tab gets for it.
  await page.evaluate(
    (record) => {
      const value = JSON.stringify(record);
      const page = globalThis;
      page.localStorage.setItem('gw-active-booking', value);
      page.dispatchEvent(new page.StorageEvent('storage', { key: 'gw-active-booking', newValue: value }));
    },
    { id: '793', userId: SESSION.userId, cancelRequested: true },
  );
  estat = 6;
  await page.clock.runFor(8000);
  await expect(page.locator('#booking-status')).toHaveText('Reserva cancel·lada.');
  await expect(page.locator('#no-taxi')).toBeHidden();
});

// Two public places as Nominatim's search answers them: the long name, and the address in parts.
const LONG_NAMES = {
  sants: {
    place_id: 11,
    osm_type: 'node',
    osm_id: 11,
    lat: '41.3790',
    lon: '2.1404',
    name: 'Estació de Sants',
    display_name:
      'Estació de Sants, Plaça dels Països Catalans, la Bordeta, Sants-Montjuïc, Barcelona, Barcelonès, Barcelona, Catalunya, 08014, Espanya',
    address: {
      railway: 'Estació de Sants',
      road: 'Plaça dels Països Catalans',
      suburb: 'la Bordeta',
      city: 'Barcelona',
      postcode: '08014',
      country: 'Espanya',
    },
  },
  glories: {
    place_id: 12,
    osm_type: 'node',
    osm_id: 12,
    lat: '41.4036',
    lon: '2.1870',
    name: '',
    display_name:
      '34, Plaça de les Glòries Catalanes, el Parc i la Llacuna del Poblenou, Sant Martí, Barcelona, Barcelonès, Barcelona, Catalunya, 08018, Espanya',
    address: {
      house_number: '34',
      road: 'Plaça de les Glòries Catalanes',
      suburb: 'el Parc i la Llacuna del Poblenou',
      city: 'Barcelona',
      postcode: '08018',
      country: 'Espanya',
    },
  },
};

/** Answers POST /booking with booking `id` and keeps each body it was sent. */
async function recordBookings(page, id) {
  const posts = [];
  await page.route('**/api/booking', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    posts.push(route.request().postDataJSON());
    return route.fulfill({ json: { serviceId: id, payment3ds2: false } });
  });
  return posts;
}

test('booking: the popup shows what will be booked and sends the short address texts', async ({ page }) => {
  await page.clock.install();
  await signIn(page);
  await page.route(
    (url) => url.host === 'nominatim.openstreetmap.org' && url.pathname === '/search',
    (route) => {
      const q = new URL(route.request().url()).searchParams.get('q') || '';
      return route.fulfill({ json: [q.includes('Sants') ? LONG_NAMES.sants : LONG_NAMES.glories] });
    },
  );
  const posts = await recordBookings(page, 7010);
  await page.route('**/api/booking/7010', (route) => route.fulfill({ json: { id: 7010, estat: 1 } }));
  await page.goto('/');
  await chooseTrip(page);
  await page.locator('.service').click();
  const book = page.getByRole('button', { name: 'Reserva', exact: true });
  await book.click();

  const popup = page.getByRole('dialog', { name: 'Confirma la reserva' });
  await expect(popup).toBeVisible();
  await expect(popup).toContainText('Taxi Eco');
  await expect(popup).toContainText('11.65 – 14.55 €');
  await expect(popup).toContainText('4 persones · 2 maletes · 3,95 km · En efectiu al taxista');
  const originLabel = popup.getByRole('textbox', { name: 'Origen' });
  const destinationLabel = popup.getByRole('textbox', { name: 'Destinació' });
  await expect(originLabel).toHaveValue('Estació de Sants - Barcelona');
  await expect(destinationLabel).toHaveValue('Plaça de les Glòries Catalanes, 34 - Barcelona');
  await expect(popup).toContainText(`Punt del mapa: ${LONG_NAMES.sants.display_name}`);
  // It opens on Tornar, so a second tap or Enter doesn't book. Restaura shows only once a label changes.
  const back = popup.getByRole('button', { name: 'Tornar' });
  await expect(back).toBeFocused();
  await expect(popup.getByRole('button', { name: /^Restaura/ })).toHaveCount(0);

  // Enter in a label doesn't book, and Tornar closes the popup without booking.
  await originLabel.fill('Estació de Sants, entrada principal');
  await originLabel.press('Enter');
  await expect(popup).toBeVisible();
  await back.click();
  await expect(popup).toBeHidden();

  // The label typed stays for the same point. Restaura brings back the suggestion.
  await book.click();
  await expect(originLabel).toHaveValue('Estació de Sants, entrada principal');
  await popup.getByRole('button', { name: "Restaura el nom suggerit per a l'origen" }).click();
  await expect(originLabel).toHaveValue('Estació de Sants - Barcelona');
  await expect(originLabel).toBeFocused();
  await originLabel.fill('Estació de Sants, entrada principal');

  // Esc closes it, and so does a click on the dimmed page beside it.
  await page.keyboard.press('Escape');
  await expect(popup).toBeHidden();
  await book.click();
  await page.mouse.click(5, 300);
  await expect(popup).toBeHidden();
  expect(posts).toHaveLength(0);

  // An emptied label is kept as such: it sends the full name. Restaura brings back the suggestion.
  await book.click();
  await destinationLabel.fill('');
  await back.click();
  await book.click();
  await expect(destinationLabel).toHaveValue('');
  await expect(destinationLabel).toHaveAttribute('placeholder', LONG_NAMES.glories.display_name);
  await popup.getByRole('button', { name: 'Restaura el nom suggerit per a la destinació' }).click();
  await expect(destinationLabel).toHaveValue('Plaça de les Glòries Catalanes, 34 - Barcelona');
  await confirmBooking(page);
  await expect(page.locator('#booking-status')).toHaveText('Cercant un taxi');
  expect(posts).toHaveLength(1);
  // The points as chosen on the map; only the texts the driver reads are the short ones.
  expect(posts[0]).toMatchObject({
    departureX: '2.1404',
    departureY: '41.379',
    departureAddress: 'Estació de Sants, entrada principal',
    arrivalX: '2.187',
    arrivalY: '41.4036',
    arrivalAddress: 'Plaça de les Glòries Catalanes, 34 - Barcelona',
    recorregut: API.estimate.info.wkt,
    priceEstimateMin: 11.65,
  });
});

test('booking: a point picked or moved on the map is suggested by its street, number and town', async ({ page }) => {
  await signIn(page);
  // What Nominatim's reverse lookup answers, for two public places: a town hall, then a village's main street.
  const answers = [
    {
      name: 'Ajuntament',
      display_name: 'Ajuntament, 1, Plaça de la Vila, Centre, el Prat de Llobregat, Baix Llobregat, Barcelona, Espanya',
      address: { amenity: 'Ajuntament', house_number: '1', road: 'Plaça de la Vila', town: 'el Prat de Llobregat' },
    },
    {
      name: 'Carrer Major',
      display_name: 'Carrer Major, Begues, Baix Llobregat, Barcelona, Espanya',
      address: { road: 'Carrer Major', village: 'Begues', municipality: 'Baix Llobregat' },
    },
  ];
  let lookups = 0;
  await page.route(
    (url) => url.host === 'nominatim.openstreetmap.org' && url.pathname === '/reverse',
    (route) => {
      const asked = new URL(route.request().url()).searchParams;
      expect(asked.get('addressdetails')).toBe('1');
      expect(asked.get('layer')).toBe('address');
      return route.fulfill({ json: answers[Math.min(lookups++, 1)] });
    },
  );
  await page.goto('/');
  await page.locator('[data-pick="origin"]').click();
  const box = await page.locator('#map').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const originField = page.locator('[name="origin"]');
  await expect(originField).toHaveValue(answers[0].display_name);
  await page.locator('[name="destination"]').fill('Glòries');
  await page.locator('[data-search="destination"]').click();
  await page.locator('[data-results="destination"] button', { hasText: 'Glòries' }).click();
  await page.locator('.service').click();
  const book = page.getByRole('button', { name: 'Reserva', exact: true });
  await book.click();
  const popup = page.getByRole('dialog', { name: 'Confirma la reserva' });
  const originLabel = popup.getByRole('textbox', { name: 'Origen' });
  await expect(originLabel).toHaveValue('Plaça de la Vila, 1 - el Prat de Llobregat');
  // A place with no address parts keeps the short name from its long one.
  await expect(popup.getByRole('textbox', { name: 'Destinació' })).toHaveValue('Plaça de les Glòries');
  await popup.getByRole('button', { name: 'Tornar' }).click();

  // The destination's marker moved: the new place's street and village, not the name of what is nearest.
  const marker = await page.locator('.leaflet-marker-icon[title="Destinació"]').boundingBox();
  await page.mouse.move(marker.x + marker.width / 2, marker.y + marker.height / 2);
  await page.mouse.down();
  await page.mouse.move(marker.x - 80, marker.y + 60, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('[name="destination"]')).toHaveValue(answers[1].display_name);
  await page.locator('.service').click();
  await book.click();
  await expect(originLabel).toHaveValue('Plaça de la Vila, 1 - el Prat de Llobregat');
  await expect(popup.getByRole('textbox', { name: 'Destinació' })).toHaveValue('Carrer Major - Begues');
});

test('booking: with no destination none is sent, and Torna-ho a provar keeps the choice', async ({ page }) => {
  const start = new Date('2026-12-02T16:00:00Z');
  await page.clock.install({ time: start });
  await signIn(page);
  // Invented booking, in the shape the API uses for one with no destination.
  const booking = {
    id: 7011,
    estat: 1,
    dataCreacio: start.toISOString(),
    import: 0,
    dataAssignacio: null,
    origenAddress: 'Estació de Sants',
    origenX: '2.1404',
    origenY: '41.379',
    destiAddress: 'Destino no facilitado',
  };
  const posts = await recordBookings(page, booking.id);
  await page.route(`**/api/booking/${booking.id}`, (route) => route.fulfill({ json: booking }));
  await page.goto('/');
  await chooseTrip(page);
  await page.locator('.service').click();
  await page.getByRole('button', { name: 'Reserva', exact: true }).click();

  const popup = page.getByRole('dialog', { name: 'Confirma la reserva' });
  const none = popup.getByRole('checkbox', { name: 'Sense destinació: la diré al taxista' });
  // Enter on the box doesn't send the form (browsers do that by default), nor does it book.
  await none.focus();
  await none.press('Enter');
  await expect(popup).toBeVisible();
  await expect(none).not.toBeChecked();
  const note = popup.getByText('Cap. La diràs al taxista quan pugis. El preu el marcarà el taxímetre.');
  await expect(note).toBeHidden();
  await none.check();
  await expect(popup.getByRole('textbox', { name: 'Destinació' })).toBeHidden();
  await expect(note).toBeVisible();
  await expect(popup).toContainText('Al taxímetre');
  await expect(popup).not.toContainText('3,95 km');
  await popup.getByRole('button', { name: 'Reserva sense destinació' }).click();
  await expect(popup).toBeHidden();

  await expect(page.locator('#booking-status')).toHaveText('Cercant un taxi');
  await expect(page.locator('#current-trip')).toContainText('Estació de Sants → sense destinació');
  // The prices and route were for the rough destination, which wasn't booked: they are gone.
  await expect(page.locator('#services .service')).toHaveCount(0);
  await expect(page.locator('#map .leaflet-overlay-pane path')).toHaveCount(0);
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({
    departureX: '2.1404',
    departureY: '41.379',
    departureAddress: 'Estació de Sants',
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

  // No taxi was found. The trip on the form still has its rough destination, so it is priced again,
  // and Torna-ho a provar opens the popup with no destination still ticked.
  Object.assign(booking, { estat: 6, dataCancelacio: new Date(+start + 200_000).toISOString() });
  await page.clock.runFor(8_000);
  const retry = page.getByRole('button', { name: 'Torna-ho a provar' });
  await expect(retry).toBeEnabled();
  Object.assign(booking, { estat: 1, dataCancelacio: null });
  await retry.click();
  await expect(none).toBeChecked();
  await popup.getByRole('button', { name: 'Reserva sense destinació' }).click();
  await expect(page.locator('#trip-wait')).toBeVisible();
  expect(posts).toHaveLength(2);
  expect(posts[1]).toMatchObject({ arrivalX: null, arrivalAddress: null, price: null, type: posts[0].type });
});

test('booking: with only a pickup, Veure preus lists the services and Reserva books with no destination', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-12-02T16:00:00Z') });
  await signIn(page);
  // Invented booking, in the shape the API uses for one with no destination.
  const booking = {
    id: 7012,
    estat: 1,
    dataCreacio: '2026-12-02T16:00:00Z',
    import: 0,
    origenAddress: 'Estació de Sants',
    origenX: '2.1404',
    origenY: '41.379',
    destiAddress: 'Destino no facilitado',
  };
  const posts = await recordBookings(page, booking.id);
  await page.route(`**/api/booking/${booking.id}`, (route) => route.fulfill({ json: booking }));
  /** @type {URLSearchParams[]} */
  const estimates = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.pathname.endsWith('/booking/data-request')) estimates.push(url.searchParams);
  });
  await page.goto('/');
  const estimate = page.getByRole('button', { name: 'Veure preus' });
  await expect(estimate).toBeDisabled();
  await page.locator('[name="origin"]').fill('Sants');
  await page.locator('[data-search="origin"]').click();
  await page.locator('[data-results="origin"] button', { hasText: 'Estació de Sants' }).click();
  await expect(estimate).toBeEnabled();
  await estimate.click();

  // The services, with no price for a destination nobody gave: the meter sets it. No route either.
  const service = page.locator('#services .service');
  await expect(service).toHaveCount(1);
  await expect(service).toContainText('Al taxímetre');
  await expect(service).not.toContainText('€');
  await expect(service).not.toContainText('km');
  await expect(page.locator('#map .leaflet-overlay-pane path')).toHaveCount(0);
  expect(estimates).toHaveLength(1);
  expect(estimates[0].get('arrivalX')).toBe(estimates[0].get('departureX'));
  expect(estimates[0].get('arrivalY')).toBe(estimates[0].get('departureY'));

  await service.click();
  await page.getByRole('button', { name: 'Reserva', exact: true }).click();
  const popup = page.getByRole('dialog', { name: 'Confirma la reserva' });
  const none = popup.getByRole('checkbox', { name: 'Sense destinació: la diré al taxista' });
  await expect(none).toBeChecked();
  await expect(none).toBeDisabled();
  await expect(popup.getByRole('textbox', { name: 'Destinació' })).toBeHidden();
  await expect(popup.getByText('Cap. La diràs al taxista quan pugis. El preu el marcarà el taxímetre.')).toBeVisible();
  await expect(popup).toContainText('Al taxímetre');
  await popup.getByRole('button', { name: 'Reserva sense destinació' }).click();
  await expect(popup).toBeHidden();

  await expect(page.locator('#booking-status')).toHaveText('Cercant un taxi');
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({
    departureAddress: 'Estació de Sants',
    arrivalX: null,
    arrivalY: null,
    arrivalAddress: null,
    recorregut: null,
    distance: null,
    price: null,
    priceEstimateMin: null,
    priceEstimateMax: null,
  });
});

test('booking: a destination added after pricing the pickup alone prices the trip again', async ({ page }) => {
  await signIn(page);
  await page.goto('/');
  await page.locator('[name="origin"]').fill('Sants');
  await page.locator('[data-search="origin"]').click();
  await page.locator('[data-results="origin"] button', { hasText: 'Estació de Sants' }).click();
  await page.getByRole('button', { name: 'Veure preus' }).click();
  await expect(page.locator('#services .service')).toContainText('Al taxímetre');
  // A destination typed but not yet chosen drops the pickup-only prices and holds Veure preus back.
  await page.locator('[name="destination"]').fill('Glòries');
  await expect(page.getByRole('button', { name: 'Veure preus' })).toBeDisabled();
  await expect(page.locator('#services .service')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Reserva', exact: true })).toBeHidden();
  await page.locator('[data-search="destination"]').click();
  await page.locator('[data-results="destination"] button', { hasText: 'Glòries' }).click();
  await expect(page.locator('#services .service')).toContainText('11.65 – 14.55 €');
  await page.locator('#services .service').click();
  await page.getByRole('button', { name: 'Reserva', exact: true }).click();
  const popup = page.getByRole('dialog', { name: 'Confirma la reserva' });
  const none = popup.getByRole('checkbox', { name: 'Sense destinació: la diré al taxista' });
  await expect(none).not.toBeChecked();
  await expect(none).toBeEnabled();
  await expect(popup.getByRole('textbox', { name: 'Destinació' })).toBeVisible();
});

test.describe('on a short screen', () => {
  test.use({ viewport: { width: 375, height: 560 } });

  test('booking: the popup opens at its top, with the title and price in view', async ({ page }) => {
    await signIn(page);
    await page.goto('/');
    await chooseTrip(page);
    await page.locator('.service').click();
    await page.getByRole('button', { name: 'Reserva', exact: true }).click();
    const popup = page.getByRole('dialog', { name: 'Confirma la reserva' });
    await expect(popup.getByRole('button', { name: 'Tornar' })).toBeFocused();
    await expect(popup.getByRole('heading', { name: 'Confirma la reserva' })).toBeInViewport();
    await expect(popup.getByText('11.65 – 14.55 €')).toBeInViewport();
    // Taller than the screen: it scrolls, and Confirma is further down.
    expect(await popup.evaluate((d) => d.scrollHeight > d.clientHeight)).toBe(true);
  });
});

test('session: the button signs out other devices by rotating the token', async ({ page }) => {
  await signIn(page);
  /** @type {string[]} */
  const bodies = [];
  await page.route('**/api/oauth/token**', async (route) => {
    bodies.push(route.request().postData() || '');
    await route.fulfill({
      json: { access_token: 'rotated', refresh_token: 'r2', token_type: 'bearer', userId: SESSION.userId },
    });
  });
  await page.goto('/');
  await page.locator('#token-btn').click();
  await page.getByRole('button', { name: 'Tancar sessió a tots els altres dispositius' }).click();
  await expect(page.locator('#token-status')).toHaveText(
    'Fet. Els altres dispositius ja no poden fer servir el token anterior.',
  );
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toContain('grant_type=refresh_token');
  expect(bodies[0]).toContain(`refresh_token=${SESSION.refresh_token}`);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('gw-session') || 'null'));
  expect(saved).toMatchObject({ access_token: 'rotated', refresh_token: 'r2', userId: SESSION.userId });
});

test('session: a token revoked from another device goes back to the login with a note', async ({ page }) => {
  await signIn(page);
  await page.route(`**/api/booking/user/${SESSION.userId}/active`, (route) =>
    route.fulfill({
      status: 403,
      json: { errorCode: 'error_206', status: 'FORBIDDEN', message: 'Log in other device' },
    }),
  );
  await page.goto('/');
  await expect(page.locator('#login-view')).toBeVisible();
  await expect(page.locator('#login-error')).toHaveText(
    "S'ha tancat la sessió des d'un altre dispositiu. Torna a entrar.",
  );
  expect(await page.evaluate(() => localStorage.getItem('gw-session'))).toBeNull();
});

test('session: a token the server no longer accepts stops the polling and shows the login', async ({
  page,
  pageErrors,
}) => {
  await page.clock.install();
  await signIn(page);
  await page.addInitScript(() => {
    localStorage.setItem('gw-active-booking', JSON.stringify({ id: '781', userId: 42 }));
  });
  let rejected = false;
  let polls = 0;
  let refreshes = 0;
  await page.route('**/api/booking/781', (route) => {
    polls++;
    if (rejected) return route.fulfill({ status: 401, json: { error: 'invalid_token' } });
    return route.fulfill({ json: { id: 781, estat: 1 } });
  });
  await page.route('**/api/oauth/token**', (route) => {
    refreshes++;
    return route.fulfill({ status: 400, json: { error: 'invalid_grant', error_description: 'Invalid refresh token' } });
  });
  try {
    await page.goto('/');
    await expect(page.locator('#booking-status')).toHaveText('Cercant un taxi');

    rejected = true;
    await page.clock.runFor(8000);
    await expect(page.locator('#login-view')).toBeVisible();
    await expect(page.locator('#login-error')).toHaveText('La sessió ja no és vàlida. Torna a entrar.');
    expect(refreshes).toBe(1);
    expect(await page.evaluate(() => localStorage.getItem('gw-session'))).toBeNull();

    // Nothing polls any more.
    const seen = polls;
    await page.clock.runFor(120_000);
    await page.waitForTimeout(300);
    expect(polls).toBe(seen);
    expect(refreshes).toBe(1);
  } finally {
    // The browser logs each refused response as a console error; only those are expected here.
    const expected = (/** @type {string} */ e) => /the server responded with a status of 40[01]/.test(e);
    pageErrors.splice(0, pageErrors.length, ...pageErrors.filter((e) => !expected(e)));
  }
});

test('session: importing a token the server refuses stays on the login with the note', async ({ page, pageErrors }) => {
  await page.route(`**/api/users/${SESSION.userId}`, (route) =>
    route.fulfill({ status: 401, json: { error: 'invalid_token' } }),
  );
  try {
    await page.goto('/');
    await page.locator('#login-import-btn').click();
    await page.locator('#token-input').fill(JSON.stringify({ access_token: 'bad', userId: SESSION.userId }));
    await page.locator('#token-import-btn').click();
    await expect(page.locator('#login-view')).toBeVisible();
    await expect(page.locator('#login-error')).toHaveText('La sessió ja no és vàlida. Torna a entrar.');
    await expect(page.locator('#booking-view')).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem('gw-session'))).toBeNull();
  } finally {
    const expected = (/** @type {string} */ e) => e.includes('the server responded with a status of 401');
    pageErrors.splice(0, pageErrors.length, ...pageErrors.filter((e) => !expected(e)));
  }
});
