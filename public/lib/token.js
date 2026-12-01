// Access token helpers. Pure functions, no DOM access, so they can be unit tested.

// Refresh this long before the access token expires. The margin also covers small clock differences
// between this device and the server, which compares the token's exp claim with its own clock.
export const REFRESH_MARGIN_MS = 5 * 60 * 1000;

// Reads the expiry from a JWT's exp claim, in ms since the epoch. Null for tokens that aren't JWTs.
export function tokenExpiresAt(accessToken) {
  const parts = String(accessToken || '').split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

// True when the token is expired or expires within the margin. Unknown expiry returns false,
// so the 401 retry in apiFetch still covers it.
export function needsRefresh(accessToken, now = Date.now(), margin = REFRESH_MARGIN_MS) {
  const expiresAt = tokenExpiresAt(accessToken);
  return expiresAt !== null && expiresAt - now <= margin;
}
