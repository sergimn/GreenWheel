import { API, expect, signIn, test } from './fixtures.js';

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
    await expect(status).toHaveText('Estat: En camí — Toyota · 1234ABC');
    await expect(freshness).toBeHidden();

    await page.clock.runFor(8000);
    await expect.poll(() => calls).toBe(2);
    await expect(status).toHaveText('Estat: En camí — Toyota · 1234ABC');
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
    await expect(status).toHaveText('Estat: En camí — Toyota · 1234ABC');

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
