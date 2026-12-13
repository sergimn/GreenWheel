import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, createApi, pickTokens } from '../public/lib/api.js';

const json = (status, body) =>
  new Response(body === undefined ? '' : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

// A fake fetch that answers from a list of handlers in order and records every call.
function fakeFetch(...handlers) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), ...init });
    const handler = handlers.shift();
    if (!handler) throw new Error(`unexpected request ${url}`);
    return handler(String(url), init);
  };
  return { fetch, calls };
}

function setup(session, ...handlers) {
  const { fetch, calls } = fakeFetch(...handlers);
  const box = { session };
  const api = createApi({
    baseUrl: 'https://api.test/api/',
    clientId: 'app',
    clientSecret: 'secret',
    getSession: () => box.session,
    setSession: (s) => (box.session = s),
    fetch,
    now: () => 1700000000000,
    uid: () => 'u1',
  });
  return { api, calls, box };
}

const session = { access_token: 'old', refresh_token: 'r1', token_type: 'Bearer', userId: 1 };

test('request: sends the bearer token, the query and a JSON body', async () => {
  const { api, calls } = setup(session, () => json(200, { ok: true }));
  const data = await api.request('/booking', { method: 'POST', body: { a: 1 }, query: { size: 50 } });
  assert.deepEqual(data, { ok: true });
  assert.equal(calls[0].url, 'https://api.test/api/booking?size=50');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers.Authorization, 'Bearer old');
  assert.equal(calls[0].headers['Content-Type'], 'application/json');
  assert.equal(calls[0].body, '{"a":1}');
});

test('request: an empty body is null and a non-JSON body is its text', async () => {
  const { api } = setup(
    null,
    () => new Response('', { status: 200 }),
    () => new Response('plain', { status: 200 }),
  );
  assert.equal(await api.request('/a'), null);
  assert.equal(await api.request('/b'), 'plain');
});

test('request: errors carry the status and the parsed body', async () => {
  const { api } = setup(session, () => json(400, { message: 'bad' }));
  await assert.rejects(api.request('/booking'), (err) => {
    assert.ok(err instanceof ApiError);
    assert.equal(err.message, 'HTTP 400');
    assert.equal(err.status, 400);
    assert.deepEqual(err.data, { message: 'bad' });
    return true;
  });
});

test('request: on a 401 it refreshes the tokens once and retries with the new token', async () => {
  const { api, calls, box } = setup(
    session,
    () => json(401),
    () => json(200, { access_token: 'new', refresh_token: 'r2', token_type: 'Bearer', userId: 1 }),
    () => json(200, { ok: true }),
  );
  assert.deepEqual(await api.request('/users/1'), { ok: true });
  assert.equal(calls[1].url, 'https://api.test/api/oauth/token?client_id=app');
  assert.match(calls[1].body, /grant_type=refresh_token/);
  assert.match(calls[1].body, /refresh_token=r1/);
  assert.equal(calls[2].headers.Authorization, 'Bearer new');
  assert.equal(box.session.access_token, 'new');
  assert.equal(box.session.refresh_token, 'r2');
});

test("request: a refresh answer without userId keeps the session's", async () => {
  const { api, box } = setup(
    session,
    () => json(401),
    () => json(200, { access_token: 'new', refresh_token: 'r2', token_type: 'Bearer' }),
    () => json(200, { ok: true }),
  );
  await api.request('/users/1');
  assert.equal(box.session.access_token, 'new');
  assert.equal(box.session.userId, 1);
});

test('request: a second 401 after the refresh is an error, not another refresh', async () => {
  const { api, calls } = setup(
    session,
    () => json(401),
    () => json(200, { access_token: 'new', refresh_token: 'r2', userId: 1 }),
    () => json(401, { error: 'invalid_token' }),
  );
  await assert.rejects(api.request('/users/1'), { status: 401 });
  assert.equal(calls.length, 3);
});

test('request: a failed refresh rejects the request', async () => {
  const { api } = setup(
    session,
    () => json(401),
    () => json(400, { error: 'invalid_grant', error_description: 'Invalid refresh token' }),
  );
  await assert.rejects(api.request('/users/1'), { message: 'Invalid refresh token' });
});

test('request: without a refresh token a 401 is returned as an error', async () => {
  const { api, calls } = setup({ ...session, refresh_token: undefined }, () => json(401));
  await assert.rejects(api.request('/users/1'), { status: 401 });
  assert.equal(calls.length, 1);
});

test('refreshTokens: parallel calls share one refresh', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const { api, calls } = setup(session, async () => {
    await gate;
    return json(200, { access_token: 'new', refresh_token: 'r2', userId: 1 });
  });
  const a = api.refreshTokens();
  const b = api.refreshTokens();
  release();
  await Promise.all([a, b]);
  assert.equal(calls.length, 1);
});

test('requestToken: password grant with basic auth from the client id and secret', async () => {
  const { api, calls } = setup(null, () => json(200, { access_token: 't', userId: 5 }));
  const tokens = await api.requestToken({ grant_type: 'password', username: 'a@b.c', password: 'pw' });
  assert.deepEqual(tokens, { access_token: 't', userId: 5 });
  assert.equal(calls[0].headers.Authorization, `Basic ${btoa('app:secret')}`);
  const form = new URLSearchParams(calls[0].body);
  assert.equal(form.get('client_id'), 'app');
  assert.equal(form.get('username'), 'a@b.c');
});

test('requestToken: the error description becomes the message', async () => {
  const { api } = setup(null, () => json(400, { error: 'invalid_grant', error_description: 'Bad credentials' }));
  await assert.rejects(api.requestToken({ grant_type: 'password' }), { message: 'Bad credentials' });
});

test('requestToken: refuses to run without a client secret', async () => {
  const api = createApi({
    baseUrl: 'https://api.test',
    clientId: 'app',
    clientSecret: '',
    getSession: () => null,
    setSession: () => {},
    fetch: async () => json(200, {}),
  });
  await assert.rejects(api.requestToken({}), { message: 'falta clientSecret a public/config.js' });
});

test('sendSmsCode: securityHash is base64 of secret, timestamp and uid', async () => {
  const { api, calls } = setup(null, () => json(200));
  await api.sendSmsCode({ prefix: '34', phone: '600123456', locale: 'ca' });
  assert.equal(calls[0].url, 'https://api.test/api/oauth/deviceNumber?clientId=app');
  assert.deepEqual(JSON.parse(calls[0].body), {
    hash: '',
    prefix: '34',
    deviceNumber: '600123456',
    locale: 'ca',
    securityHash: btoa('secret1700000000000u1'),
    timestamp: '1700000000000',
    uid: 'u1',
  });
});

test('pickTokens: keeps the session fields and defaults the token type', () => {
  assert.deepEqual(pickTokens({ access_token: 'a', refresh_token: 'r', userId: 1, scope: 'x' }), {
    access_token: 'a',
    refresh_token: 'r',
    token_type: 'Bearer',
    userId: 1,
  });
});
