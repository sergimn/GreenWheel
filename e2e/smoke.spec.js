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
  // A language change keeps the label (the other languages fall back to Catalan).
  await page.locator('#lang-select').selectOption('en');
  await expect(retry).toBeVisible();
  Object.assign(booking, { estat: 1, dataCancelacio: null });
  await retry.click();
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
