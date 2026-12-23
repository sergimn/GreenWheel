# Green Wheel

Static frontend for the Taxi Ecològic booking API: plain ES modules in `public/`, served as they are, with no build step and no backend. Setup and scripts are in `README.md`.

## Code layout

- `public/app.js`: what each screen does, and the wiring to the page
- `public/views.js`: switches between the login, booking, history and session screens
- `public/map.js`: Leaflet drawing (route, live taxi, past trips)
- `public/lib/api.js`: OAuth and requests to the taxi API, with token refresh
- `public/lib/model.js`: the API's responses turned into clearly named objects, status and payment codes
- `public/lib/booking.js`: the estimate and booking requests. A trip may have only a pickup: its estimate asks for a trip ending at the pickup, only to list the services, and shows no price or route. `NO_DESTINATION` is what a booking with no destination sends. Whether the real API accepts it is unverified: it is tried by hand, never from tests or by an agent, and changed there
- `public/lib/confirm.js`: the popup Reserva opens before booking: the short address texts it suggests for the driver, "Street, Number - City" from Nominatim's address parts (`addressdetails=1`; the city is `city`, else `town`, `village`, `municipality`), with the place's name instead of the street for a place searched by name that has no number (never for a point picked on the map or located by the browser, whose lookup asks with `layer=address` so a nearby door's number wins over a bench or shop with no number), or a short name from the long one when a point has no parts (only the texts sent change, never the map points), the no-destination choice, and the service summary
- `public/lib/countries.js`: the SMS login's country list, each entry a flag, a name and a calling code. Spain, Andorra, France and Portugal are written there and in `index.html` and show at once. Every other country comes from libphonenumber-js's data file (`metadata.min.json`, its `country_calling_codes`; none of its code is loaded), which `app.js` fetches from unpkg with an SRI hash when the login shows (never with a saved session), and drops on signing in. Names come from the browser (`Intl.DisplayNames`) in the current language, so none are written in `strings.js`
- `public/lib/poller.js`: polling on chained timeouts, with late replies dropped and backoff on errors
- `public/lib/trip.js`: a live booking as the passenger sees it: phases (searching, approaching, at the door…), the stepper and the headline
- `public/sw.js`: the service worker that shows trip alerts (Android browsers show notifications only through one). It caches nothing; it is registered only once Avisos is on, and a tap on an alert brings the tab back
- `public/manifest.json` and `public/icons/`: what lets a phone install the page. Its paths are relative, because Pages serves the site from a subfolder. The PNGs are drawn from `logo.svg`: redraw them if it changes. The maskable one (Android crops it to its own shape) and the iPhone one have a full-bleed background, and the maskable drawing stays inside the central circle that is 80% of the width. There is no offline mode: installing needs no service worker
- `public/lib/alerts.js`: which phase changes alert, the page title per phase, the Avisos button's state. Alerts are opt-in only: the permission prompt appears only when the Avisos button is pressed, never on load or at Reserva
- `public/lib/history.js`: a past trip's detail: which lines its map draws (GPS trail, planned route) and the legend naming them; with neither, no map or legend is shown
- `public/lib/summary.js`: the summary shown when a trip finishes
- `public/lib/approach.js`: the assigned car and its approach: plate, assignment time, distance to the pickup, how old the taxi's position is
- `public/lib/geo.js`: geometry helpers for tracking (distance between points)
- `public/lib/storage.js`: `localStorage`, failing quietly when it is blocked
- `public/lib/format.js`: formatting and parsing helpers
- `public/lib/version.js`: the commit shown and linked in the top bar. `public/version.js` sets it and is not committed: `scripts/write-version.js` writes it from git on `npm install`, `npm run serve` and the git hooks after a commit, checkout, merge or rebase (not after `git reset`), and the Pages deploy writes it too. A raw.githack PR preview has no such file, so the commit and repository (a fork's own, for its previews) are read from its URL, and the page asks GitHub's API which PR holds that commit to show `<sha>-PR<n>` (the plain commit if GitHub doesn't answer)
- `public/lib/i18n.js`, `public/lib/strings.js`: UI texts. Only Catalan is written; other languages fall back to it. Static texts in `index.html` carry `data-i18n` keys and must match `strings.js` (a unit test checks this).

Code in `public/lib/` has no DOM access. New logic that can live there should, with a unit test.

## Conventions

- UI texts: add a key to `public/lib/strings.js` (Catalan) and use `t('key')`. Static texts in `index.html` get `data-i18n="key"` and keep the Catalan text inline, and `tests/i18n.test.js` checks that the two match. Only put `data-i18n` on elements that hold plain text: it replaces the whole text.
- API data: read new response fields in `public/lib/model.js` and give them clear names there. Use `STATUS`, `PAYMENT` and `FINAL_STATUSES` instead of bare codes.
- Types: JSDoc in `public/`, checked by `npm run typecheck`. Globals from `<script>` tags (`L`, `window.GW_CONFIG`) are declared in `types/globals.d.ts`.
- Tests: unit tests in `tests/` for `public/lib/`. The Playwright smoke tests in `e2e/` answer every outside request in `e2e/fixtures.js`, and fail if the taxi API gets a request they don't mock, so nothing reaches the real service. GET `/booking/user/{id}/active` answers `[]` unless a test sets `test.use({ activeBookings: [...] })`.
- No personal data in tests, fixtures or commits: no real names, phone numbers, emails, user or booking ids, tokens, home addresses or coordinates that locate a person. Recorded API responses are only a model for the shape: copy the field names and the kind of values, then use made-up people and public places (Estació de Sants, Plaça de les Glòries).
- Leaflet is pinned three times: the unpkg URL and SRI hash in `index.html`, and the `leaflet` devDependency the smoke tests serve. Update all three together.
- libphonenumber-js is pinned the same way: the unpkg URL and SRI hash in `public/lib/countries.js`, and the `libphonenumber-js` devDependency the tests read (a unit test checks the three agree). Update all three together.
- Before pushing: `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:e2e`.
