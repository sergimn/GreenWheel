// Client for the Taxi Ecològic REST API: OAuth (mirrors OauthService in the official app's bundle)
// and authenticated JSON requests. No DOM access, and fetch is passed in, so it can be unit tested.
import { t } from './i18n.js';

/**
 * @typedef {object} Session
 * @property {string} access_token
 * @property {string} [refresh_token]
 * @property {string} token_type
 * @property {number | string} userId
 * @property {any} [user]  the profile from GET /users/{id}, when it could be loaded
 */

/** An error from the API, with the HTTP status and the parsed body when there was one. */
export class ApiError extends Error {
  /** @param {number} status @param {unknown} data */
  constructor(status, data) {
    super(`HTTP ${status}`);
    this.status = status;
    this.data = data;
  }
}

/**
 * True for the API's answer to a token that was revoked because the account signed in or rotated
 * its tokens on another device: HTTP 403 with errorCode "error_206" ("Log in other device").
 * @param {number} status @param {unknown} data
 */
export function isSessionEndedElsewhere(status, data) {
  return status === 403 && /** @type {any} */ (data)?.errorCode === 'error_206';
}

/** The session fields from a token response. @param {any} tokens @returns {Session} */
export function pickTokens(tokens) {
  return {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    token_type: tokens.token_type || 'Bearer',
    userId: tokens.userId,
  };
}

/** 32 random hex characters, like the official app's uid. */
export function randomUid() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * @param {object} options
 * @param {string} options.baseUrl
 * @param {string} options.clientId
 * @param {string} options.clientSecret
 * @param {() => Session | null} options.getSession
 * @param {(session: Session) => void} options.setSession  called with the new tokens after a refresh
 * @param {(reason: 'elsewhere' | 'rejected') => void} [options.onSessionEnded]  called when the server stops
 *   accepting the session: another device took it over ('elsewhere'), or its token was refused and could not
 *   be refreshed ('rejected')
 * @param {typeof fetch} [options.fetch]
 * @param {() => number} [options.now]
 * @param {() => string} [options.uid]
 */
export function createApi({
  baseUrl,
  clientId,
  clientSecret,
  getSession,
  setSession,
  onSessionEnded = () => {},
  fetch: fetchImpl = (...args) => globalThis.fetch(...args),
  now = Date.now,
  uid = randomUid,
}) {
  const base = baseUrl.replace(/\/$/, '');

  function requireSecret() {
    if (!clientSecret) throw new Error(t('login.missingSecret'));
  }

  /**
   * Step 1 of phone login: asks the backend to send an SMS code.
   * securityHash = base64(secret + timestamp + uid), as in the official app.
   * @param {{ prefix: string, phone: string, locale: string }} p
   */
  async function sendSmsCode({ prefix, phone, locale }) {
    requireSecret();
    const timestamp = now().toString();
    const id = uid();
    const securityHash = btoa(clientSecret + timestamp + id);
    const res = await fetchImpl(`${base}/oauth/deviceNumber?clientId=${clientId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hash: '', prefix, deviceNumber: phone, locale, securityHash, timestamp, uid: id }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  }

  /**
   * Password grant (email + password, or prefix@phone + SMS code) and refresh_token grant.
   * @param {Record<string, string>} fields
   */
  async function requestToken(fields) {
    requireSecret();
    const form = new URLSearchParams({ client_id: clientId, ...fields });
    const res = await fetchImpl(`${base}/oauth/token?client_id=${clientId}`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new ApiError(res.status, data);
      err.message = data.error_description || data.error || `HTTP ${res.status}`;
      throw err;
    }
    return data;
  }

  /** @type {Promise<void> | null} */
  let refreshing = null;

  // Requests that get a 401 at the same time share one refresh, so the refresh token is used once.
  // The API then revokes the previous access and refresh tokens, wherever they are held (checked by
  // hand in Dec 2026: both answer 403 error_206 afterwards), so a copy of this session elsewhere is
  // signed out.
  function refreshTokens() {
    refreshing ??= (async () => {
      const session = getSession();
      if (!session?.refresh_token) throw new Error('no refresh token');
      let tokens;
      try {
        tokens = await requestToken({ grant_type: 'refresh_token', refresh_token: session.refresh_token });
      } catch (err) {
        // A 400, 401 or 403 means the refresh token itself was refused; a network error, a 408, a 429
        // or a 5xx may pass.
        const refused = err instanceof ApiError && [400, 401, 403].includes(err.status);
        if (refused && getSession() === session) {
          onSessionEnded(isSessionEndedElsewhere(err.status, err.data) ? 'elsewhere' : 'rejected');
        }
        throw err;
      }
      // A refresh answer without userId keeps the session's: the account doesn't change.
      setSession({ ...session, ...pickTokens(tokens), userId: tokens.userId ?? session.userId });
    })().finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  /**
   * An authenticated JSON request. On a 401 the tokens are refreshed once and the request retried.
   * A 403 error_206 ends the session, unless the tokens were rotated here while it was out, and so
   * does a 401 that a refresh could not fix.
   * @param {string} path
   * @param {{ method?: string, body?: unknown, query?: Record<string, unknown> }} [options]
   * @returns {Promise<any>} the parsed JSON body, the text when it isn't JSON, or null when empty
   */
  async function request(path, { method = 'GET', body, query } = {}, retry = true) {
    const url = new URL(base + path);
    if (query) for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
    /** @type {Record<string, string>} */
    const headers = {};
    const session = getSession();
    if (session) headers.Authorization = `${session.token_type} ${session.access_token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetchImpl(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });

    if (res.status === 401 && retry && session?.refresh_token) {
      await refreshTokens();
      return request(path, { method, body, query }, false);
    }
    const text = await res.text();
    let data;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!res.ok) {
      if (isSessionEndedElsewhere(res.status, data)) {
        const current = getSession();
        // Sent with tokens this page has since replaced (a rotation while it was out): try again with
        // the new ones, for the same user only.
        if (retry && current && current !== session && String(current.userId) === String(session?.userId)) {
          return request(path, { method, body, query }, false);
        }
        if (current === session) onSessionEnded('elsewhere');
      }
      // A 401 here comes after a refresh (or with nothing to refresh with): the token is not accepted.
      // A failed refresh has already reported it.
      if (res.status === 401 && session && getSession() === session) onSessionEnded('rejected');
      throw new ApiError(res.status, data);
    }
    return data;
  }

  return { sendSmsCode, requestToken, refreshTokens, request };
}
