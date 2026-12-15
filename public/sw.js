// The service worker for trip alerts. Android browsers show a notification only through a service
// worker (`new Notification()` throws there), so the page registers this file once the passenger turns
// Avisos on, and shows its alerts with registration.showNotification(). It caches nothing and handles
// no requests: a tap on an alert only brings the Green Wheel tab back.

/** @type {any} the service worker's global scope (the page's types know only Window) */
const sw = self;

sw.addEventListener('install', () => sw.skipWaiting());
sw.addEventListener('activate', (/** @type {any} */ event) => event.waitUntil(sw.clients.claim()));

sw.addEventListener('notificationclick', (/** @type {any} */ event) => {
  event.notification.close();
  event.waitUntil(focusPage());
});

// The open Green Wheel tab if there is one, else a new one.
async function focusPage() {
  const pages = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const open = pages.find((/** @type {any} */ c) => c.url.startsWith(sw.registration.scope));
  if (open) return open.focus();
  // index.html by name: a PR preview (raw.githack) serves no page for the bare folder.
  return sw.clients.openWindow(new URL('index.html', sw.registration.scope).href);
}
