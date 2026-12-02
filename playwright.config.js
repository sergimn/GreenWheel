import { defineConfig, devices } from '@playwright/test';

// Smoke tests for the real page in Chromium (npm run test:e2e). They need no server and no network:
// e2e/fixtures.js serves public/ and answers the taxi API, Nominatim and the map tiles itself.
export default defineConfig({
  testDir: 'e2e',
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://greenwheel.test',
    trace: 'retain-on-failure',
  },
});
