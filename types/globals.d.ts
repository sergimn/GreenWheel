// Globals the browser code reads, set by <script> tags in index.html.

// Leaflet, loaded from unpkg. Typed loosely: the app uses a small part of it.
declare const L: any;

interface Window {
  // public/config.js
  GW_CONFIG?: {
    apiUrl?: string;
    clientId?: string;
    clientSecret?: string;
    locale?: string;
  };
  // public/version.js, overwritten with the commit by the Pages deploy
  GW_VERSION?: string;
}
