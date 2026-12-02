import { defineConfig, devices } from '@playwright/test';

// Takes the README screenshot (npm run screenshot). Uses the same mocks as the smoke tests, but loads
// the real OpenStreetMap tiles so the map looks right.
export default defineConfig({
  testDir: 'docs',
  testMatch: '*.shot.js',
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://greenwheel.test',
    viewport: { width: 1280, height: 760 },
    deviceScaleFactor: 2,
  },
});
