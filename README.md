# Green Wheel

An alternative web frontend for the Taxi Ecològic booking API. It is a static site with no backend of its own: the browser calls the taxi API, OpenStreetMap and Nominatim directly.

## Setup

```bash
npm install                                  # also installs the git hooks
npm run serve                                # http://localhost:8080
```

## Scripts

- `npm run lint`: ESLint
- `npm run typecheck`: TypeScript checks the JavaScript in `public/` against its JSDoc types. Nothing is compiled.
- `npm run format` / `npm run format:check`: Prettier
- `npm test`: unit tests (Node test runner, everything in `public/lib/`)
- `npm run test:e2e`: smoke tests of the real page in Chromium (Playwright). Run `npx playwright install chromium` once first. They answer every outside request themselves, so they never call the real taxi API.

A pre-commit hook runs ESLint and Prettier on staged files. CI runs lint, type check, format check, unit tests and the smoke tests on every push and pull request. Renovate keeps dependencies and GitHub Actions up to date.

## Code layout

- `public/app.js`: what each screen does, and the wiring to the page
- `public/views.js`: switches between the login, booking, history and session screens
- `public/map.js`: Leaflet drawing (route, live taxi, past trips)
- `public/lib/api.js`: OAuth and requests to the taxi API, with token refresh
- `public/lib/model.js`: the API's responses turned into clearly named objects, status and payment codes
- `public/lib/booking.js`: the estimate and booking requests
- `public/lib/storage.js`: `localStorage`, failing quietly when it is blocked
- `public/lib/format.js`: formatting and parsing helpers
- `public/lib/i18n.js`, `public/lib/strings.js`: UI texts. Only Catalan is written; other languages fall back to it. Static texts in `index.html` carry `data-i18n` keys and must match `strings.js` (a unit test checks this).

Code in `public/lib/` has no DOM access. New logic that can live there should, with a unit test.
