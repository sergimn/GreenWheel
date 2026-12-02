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
  await page.clock.install();
  await signIn(page);
  await page.addInitScript(() => {
    localStorage.setItem('gw-active-booking', JSON.stringify({ id: '902', userId: 42 }));
  });
  let calls = 0;
  await page.route('**/api/booking/902', (route) => {
    calls += 1;
    if (calls === 1) return route.fulfill({ json: { id: 902, estat: 2, marca: 'Toyota', matricula: '1234ABC' } });
    return route.fulfill({ status: 503, json: { error: 'down' } });
  });
  await page.goto('/');
  await expect(page.locator('#booking-status')).toHaveText('Estat: En camí — Toyota · 1234ABC');
  await expect(page.locator('#booking-freshness')).toBeHidden();

  await page.clock.runFor(8000);
  await expect.poll(() => calls).toBe(2);
  await expect(page.locator('#booking-status')).toHaveText('Estat: En camí — Toyota · 1234ABC');
  await expect(page.locator('#booking-freshness')).toHaveText('Actualitzat fa 8 s');

  // The second error waits 16 s, not 8.
  await page.clock.runFor(8000);
  expect(calls).toBe(2);
  await page.clock.runFor(8000);
  await expect.poll(() => calls).toBe(3);
  await expect(page.locator('#booking-freshness')).toHaveText('Actualitzat fa 24 s');

  // The browser logs each 503 as a console error; those are expected here.
  pageErrors.splice(0, pageErrors.length, ...pageErrors.filter((e) => !e.includes('503')));
});
