# Green Wheel

An alternative web frontend for the Taxi Ecològic booking API. It is a static site with no backend of its own: the browser calls the taxi API, OpenStreetMap and Nominatim directly.

![Green Wheel booking screen: a trip from Sants to the Sagrada Família on the map, with three taxi services and their prices](docs/screenshot.jpg)

## Install on a phone

Open the deployed site and choose "Install app" or "Add to Home screen" in the browser's menu (on an iPhone, in Safari's Share menu). It still needs a connection.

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
