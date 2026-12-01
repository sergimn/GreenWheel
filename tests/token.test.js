import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsRefresh, tokenExpiresAt } from '../public/lib/token.js';

// Builds an unsigned JWT with the given payload. The app only reads the payload.
const b64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const jwt = (payload) => `${b64url({ alg: 'none' })}.${b64url(payload)}.signature`;

const NOW = 1_800_000_000_000; // ms
const exp = (secondsFromNow) => jwt({ exp: Math.floor(NOW / 1000) + secondsFromNow });

test('tokenExpiresAt: reads the exp claim in milliseconds', () => {
  assert.equal(tokenExpiresAt(jwt({ exp: 1_800_000_000 })), 1_800_000_000_000);
});

test('tokenExpiresAt: returns null for tokens that are not JWTs or have no exp', () => {
  assert.equal(tokenExpiresAt('opaque-token'), null);
  assert.equal(tokenExpiresAt(jwt({ sub: 'user' })), null);
  assert.equal(tokenExpiresAt(undefined), null);
});

test('needsRefresh: false while the token is well before expiry', () => {
  assert.equal(needsRefresh(exp(3600), NOW), false);
});

test('needsRefresh: true within the margin before expiry', () => {
  assert.equal(needsRefresh(exp(60), NOW), true);
});

test('needsRefresh: true once the token has expired', () => {
  assert.equal(needsRefresh(exp(-10), NOW), true);
});

test('needsRefresh: false when the expiry is unknown, so the 401 retry handles it', () => {
  assert.equal(needsRefresh('opaque-token', NOW), false);
});
