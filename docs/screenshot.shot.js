// Saves docs/screenshot.jpg for the README: a signed-in trip from Sants to the Sagrada Família, with prices.
// The taxi API and Nominatim are mocked (e2e/fixtures.js); only the map tiles come from OpenStreetMap.
import { expect, signIn, test } from '../e2e/fixtures.js';

const SANTS = {
  lat: '41.3790',
  lon: '2.1404',
  display_name: 'Estació de Sants, Plaça dels Països Catalans, Sants, Barcelona',
};
const SAGRADA = {
  lat: '41.4036',
  lon: '2.1744',
  display_name: 'Basílica de la Sagrada Família, Carrer de Mallorca, 401, Eixample, Barcelona',
};

// Carrer de Tarragona, Gran Via and Carrer de la Marina.
const ROUTE =
  'LINESTRING(2.1404 41.3790, 2.1489 41.3751, 2.1543 41.3790, 2.1600 41.3826, 2.1637 41.3858, ' +
  '2.1685 41.3894, 2.1754 41.3946, 2.1806 41.3986, 2.1758 41.4032, 2.1744 41.4036)';

const service = (id, ca, people, bagagge, min, max) => ({
  id,
  title: { ca, es: ca },
  people,
  bagagge,
  closedPrice: false,
  priceStimate: [min, max],
});

const ESTIMATE = {
  groupService: [
    {
      profileId: 0,
      services: [
        service(1, 'Taxi Eco', 4, 2, 13.2, 16.4),
        service(2, 'Taxi Eco XL', 6, 4, 16.8, 20.9),
        service(3, 'Taxi adaptat', 4, 1, 13.2, 16.4),
      ],
    },
  ],
  info: { wkt: ROUTE, distance: '5.42', time: 960 },
};

test('README screenshot', async ({ page }) => {
  // Routes added later win over the fixture's catch-all.
  await page.route('https://tile.openstreetmap.org/**', (route) => route.continue());
  await page.route('https://nominatim.openstreetmap.org/**', (route) => {
    const q = (new URL(route.request().url()).searchParams.get('q') || '').toLowerCase();
    return route.fulfill({ json: q.includes('sants') ? [SANTS] : q.includes('sagrada') ? [SAGRADA] : [] });
  });
  await page.route('https://booking.taxiecologic.com/api/booking/data-request**', (route) =>
    route.fulfill({ json: ESTIMATE }),
  );

  await signIn(page);
  await page.goto('/');
  await page.locator('[name="origin"]').fill('Sants');
  await page.locator('[data-search="origin"]').click();
  await page.locator('[data-results="origin"] button').first().click();
  await page.locator('[name="destination"]').fill('Sagrada Família');
  await page.locator('[data-search="destination"]').click();
  await page.locator('[data-results="destination"] button').first().click();
  await expect(page.locator('.service')).toHaveCount(3);
  // Picking a result zooms to it, so price the trip again to fit the whole route on the map.
  await page.waitForTimeout(500);
  await page.locator('#estimate-btn').click();
  await page.locator('.service').first().click();
  await expect(page.locator('#book-btn')).toBeVisible();

  await page.waitForLoadState('networkidle'); // map tiles
  await page.screenshot({ path: 'docs/screenshot.jpg', quality: 85 });
});
