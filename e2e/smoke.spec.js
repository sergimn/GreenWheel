import { API, expect, SESSION, signIn, test } from './fixtures.js';

test.afterEach(({ pageErrors, unexpected }) => {
  expect(pageErrors, 'console errors').toEqual([]);
  expect(unexpected, 'taxi API requests without a mock').toEqual([]);
});

test('signed out: the login screen loads in Catalan', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#login-view')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Entra' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Envia codi' })).toBeVisible();
  await expect(page.locator('#token-btn')).toBeVisible();
  await expect(page.locator('#history-btn')).toBeHidden();
  await expect(page.locator('#app-version')).toHaveText('dev');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ca');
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

test('signed in: the history lists past trips and shows their details', async ({ page }) => {
  await signIn(page);
  await page.goto('/');
  await page.locator('#history-btn').click();
  await expect(page.locator('#history-view')).toBeVisible();
  const row = page.locator('.history-row');
  await expect(row).toContainText('Estació de Sants');
  await expect(row).toContainText('Finalitzat');
  await row.click();
  const detail = page.locator('#history-detail');
  await expect(detail).toContainText(`Reserva${API.detail.id}`);
  await expect(detail).toContainText('Preu final12.40 €');
  await expect(detail).toContainText('VehicleToyota · 1234ABC');
  await expect(detail).toContainText('PagamentEfectiu');
  await expect(page.locator('#trip-map .leaflet-overlay-pane path')).toHaveCount(4); // 2 lines, start and end;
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
    dataAssignacio: '2026-12-01T10:02:41Z',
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

test('booking: the search timer runs, and a search with no taxi offers to book again', async ({ page }) => {
  const start = new Date('2026-12-02T16:00:00Z');
  await page.clock.install({ time: start });
  await signIn(page);
  // Invented booking: no names, phones or real coordinates.
  const booking = { id: 7001, estat: 1, dataCreacio: start.toISOString(), import: 0, dataAssignacio: null };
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

  // The same trip, newly priced, with the same service chosen: one tap books it again.
  await expect(page.locator('.service.selected')).toContainText('Taxi Eco');
  const retry = page.getByRole('button', { name: 'Torna-ho a provar' });
  await expect(retry).toBeEnabled();
  Object.assign(booking, { estat: 1, dataCancelacio: null });
  await retry.click();
  await expect(noTaxi).toBeHidden();
  await expect(wait).toBeVisible();
  expect(posts).toHaveLength(2);
  expect(posts[1].type).toBe(posts[0].type);
  expect(posts[1].recorregut).toBe(posts[0].recorregut);
});

test('live booking: a cancel sent before a reload is not shown as no taxi', async ({ page }) => {
  const id = 779;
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
});
