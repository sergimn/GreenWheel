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
  const text = "No s'ha assignat cap taxi. La reserva s'ha cancel·lat.";
  await expect(page.locator('#booking-status')).toHaveText(text);
  await expect(page.locator('#booking-alert')).toHaveText(text);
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

test('live booking: cancelling from this page says so once, even if a poll answers first', async ({ page }) => {
  let cancelled = false;
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  await trackBooking(page, 781, () => ({ id: 781, estat: cancelled ? 6 : 1 }));
  await page.route('**/api/booking/781/cancel**', async (route) => {
    cancelled = true; // the server has cancelled it: polls now answer status 6
    await held;
    await route.fulfill({ json: {} });
  });
  await expect(page.locator('#booking-status')).toHaveText('Cercant un taxi');
  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('#cancel-btn').click();
  await expect.poll(() => cancelled).toBe(true);

  // A poll answers status 6 while the cancel is still out: it must not show "no taxi".
  await page.clock.runFor(8000);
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
