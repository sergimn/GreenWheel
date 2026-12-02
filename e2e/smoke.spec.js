import { activeEntry, API, expect, signIn, signInTracking, test } from './fixtures.js';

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

/** Picks Sants → Glòries. @param {import('@playwright/test').Page} page */
async function chooseTrip(page) {
  await page.locator('[name="origin"]').fill('Sants');
  await page.locator('[data-search="origin"]').click();
  await page.locator('[data-results="origin"] button', { hasText: 'Estació de Sants' }).click();
  await page.locator('[name="destination"]').fill('Glòries');
  await page.locator('[data-search="destination"]').click();
  await page.locator('[data-results="destination"] button', { hasText: 'Glòries' }).click();
}

test('signed in: choosing two addresses shows the prices', async ({ page }) => {
  await signIn(page);
  await page.goto('/');
  await expect(page.locator('#booking-view')).toBeVisible();
  await expect(page.locator('#map .leaflet-tile-pane')).toBeAttached();

  await chooseTrip(page);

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

test.describe('a taxi booked by phone', () => {
  test.use({ activeBookings: [activeEntry(API.phoneBooking)] });

  test('is offered on load, and following it rebuilds the trip with the operator note', async ({ page }) => {
    await signIn(page);
    await page.goto('/');
    const offer = page.locator('#active-bookings .active-booking');
    await expect(offer).toContainText('Tens un taxi en curs: Carrer de Mallorca, 401, Barcelona → bcn, España');
    await offer.getByRole('button', { name: 'Segueix-lo' }).click();

    await expect(page.locator('#active-bookings')).toBeHidden();
    const trip = page.locator('#current-trip');
    await expect(trip).toContainText(`Reserva ${API.phoneBooking.id}`);
    await expect(trip).toContainText('Carrer de Mallorca, 401, Barcelona → bcn, España');
    await expect(trip).toContainText('Preu estimat: 11.7 – 14.6 €');
    // No taxi yet: the note is open, as written.
    const note = trip.locator('details.operator-note');
    await expect(note).toHaveAttribute('open', '');
    await expect(note.locator('summary')).toHaveText('Nota de la central (en fer la reserva)');
    await expect(note.locator('p')).toHaveText('AVISAT DE RETARD DE 15 MINUTS');
    await expect(page.locator('#booking-status')).toHaveText('Estat: Integrat');
    await expect(page.locator('[name="origin"]')).toHaveValue('Carrer de Mallorca, 401, Barcelona');
    // "bcn, España" is the city centre: an origin marker, but no destination marker and no route.
    await expect(page.locator('#map .leaflet-marker-icon')).toHaveCount(1);
    await expect(page.locator('#map .leaflet-overlay-pane path')).toHaveCount(0);
    await expect(page.locator('#cancel-btn')).toBeVisible();
  });

  test('stops a second booking', async ({ page }) => {
    await signIn(page);
    await page.goto('/');
    await expect(page.locator('#active-bookings .active-booking')).toBeVisible();
    await chooseTrip(page);
    await page.locator('.service').click();
    await page.getByRole('button', { name: 'Reserva', exact: true }).click();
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
    await expect(page.locator('#booking-status')).toHaveText('Estat: En camí — Toyota · 1234ABC');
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
