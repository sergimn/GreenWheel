import { activeEntry, API, expect, SESSION, signIn, signInTracking, test } from './fixtures.js';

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

/** Picks Sants → Glòries. @param {import('@playwright/test').Page} page */
async function chooseTrip(page) {
  await page.locator('[name="origin"]').fill('Sants');
  await page.locator('[data-search="origin"]').click();
  await page.locator('[data-results="origin"] button', { hasText: 'Estació de Sants' }).click();
  await page.locator('[name="destination"]').fill('Glòries');
  await page.locator('[data-search="destination"]').click();
  await page.locator('[data-results="destination"] button', { hasText: 'Glòries' }).click();
}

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
    await expect(page.locator('#booking-status')).toHaveText('Cercant un taxi');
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
