# Green Wheel

An alternative web frontend for the Taxi Ecològic booking API. It is a static site with no backend of its own: the browser calls the taxi API, OpenStreetMap and Nominatim directly.

## Setup

```bash
npm install                                  # also installs the git hooks
npm run serve                                # http://localhost:8080
```

## Scripts

- `npm run lint`: ESLint
- `npm run format` / `npm run format:check`: Prettier
- `npm test`: unit tests (Node test runner, pure helpers in `public/lib/format.js`)

A pre-commit hook runs ESLint and Prettier on staged files. CI runs lint, format check and tests on every push and pull request. Renovate keeps dependencies and GitHub Actions up to date.
