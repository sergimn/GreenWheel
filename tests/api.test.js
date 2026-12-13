import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, createApi, isSessionEndedElsewhere, pickTokens } from '../public/lib/api.js';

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

test('isSessionEndedElsewhere: only a 403 with error_206', () => {
  assert.equal(isSessionEndedElsewhere(403, { errorCode: 'error_206', message: 'Log in other device' }), true);
  assert.equal(isSessionEndedElsewhere(403, { errorCode: 'error_100' }), false);
  assert.equal(isSessionEndedElsewhere(401, { errorCode: 'error_206' }), false);
  assert.equal(isSessionEndedElsewhere(403, null), false);
});

function setupEnded(session, ...handlers) {
  const { fetch, calls } = fakeFetch(...handlers);
  const box = { session, ended: 0 };
  const api = createApi({
    baseUrl: 'https://api.test/api',
    clientId: 'app',
    clientSecret: 'secret',
    getSession: () => box.session,
    setSession: (s) => (box.session = s),
    onSessionEnded: () => box.ended++,
    fetch,
  });
  return { api, calls, box };
}

const takenOver = { errorCode: 'error_206', status: 'FORBIDDEN', message: 'Log in other device' };

test('request: a token revoked by another device calls onSessionEnded and rejects', async () => {
  const { api, box } = setupEnded(session, () => json(403, takenOver));
  await assert.rejects(api.request('/users/1'), { status: 403 });
  assert.equal(box.ended, 1);
});

test('request: an error_206 after another account was imported does not end it', async () => {
  const box = { session, ended: 0 };
  const api = createApi({
    baseUrl: 'https://api.test/api',
    clientId: 'app',
    clientSecret: 'secret',
    getSession: () => box.session,
    setSession: (s) => (box.session = s),
    onSessionEnded: () => box.ended++,
    fetch: async () => {
      box.session = { ...session, access_token: 'other', userId: 2 }; // another account imported meanwhile
      return json(403, takenOver);
    },
  });
  await assert.rejects(api.request('/users/1'), { status: 403 });
  assert.equal(box.ended, 0);
});

test('refreshTokens: a refresh token revoked by another device calls onSessionEnded', async () => {
  const { api, box } = setupEnded(session, () => json(403, { ...takenOver, error: 'invalid_request' }));
  await assert.rejects(api.refreshTokens());
  assert.equal(box.ended, 1);
});

test('refreshTokens: stores the new tokens and sends the old refresh token', async () => {
  const { api, calls, box } = setupEnded(session, () =>
    json(200, { access_token: 'new', refresh_token: 'r2', token_type: 'bearer', userId: 1 }),
  );
  await api.refreshTokens();
  assert.match(calls[0].body, /grant_type=refresh_token&refresh_token=r1/);
  assert.equal(box.session.access_token, 'new');
  assert.equal(box.session.refresh_token, 'r2');
  assert.equal(box.ended, 0);
});

test('request: an error_206 for tokens rotated here meanwhile is retried with the new ones', async () => {
  const box = { session, ended: 0 };
  /** @type {string[]} */
  const auth = [];
  const replies = [
    () => {
      box.session = { ...session, access_token: 'rotated', refresh_token: 'r2' }; // the button, while this was out
      return json(403, takenOver);
    },
    () => json(200, { ok: true }),
  ];
  const api = createApi({
    baseUrl: 'https://api.test/api',
    clientId: 'app',
    clientSecret: 'secret',
    getSession: () => box.session,
    setSession: (s) => (box.session = s),
    onSessionEnded: () => box.ended++,
    fetch: async (_url, init) => {
      auth.push(init.headers.Authorization);
      return replies.shift()();
    },
  });
  assert.deepEqual(await api.request('/booking/1'), { ok: true });
  assert.deepEqual(auth, ['Bearer old', 'Bearer rotated']);
  assert.equal(box.ended, 0);
});

test('refreshTokens: an error_206 after another session was imported does not end that one', async () => {
  const box = { session, ended: 0 };
  const api = createApi({
    baseUrl: 'https://api.test/api',
    clientId: 'app',
    clientSecret: 'secret',
    getSession: () => box.session,
    setSession: (s) => (box.session = s),
    onSessionEnded: () => box.ended++,
    fetch: async () => {
      box.session = { access_token: 'x', refresh_token: 'y', token_type: 'Bearer', userId: 2 };
      return json(403, takenOver);
    },
  });
  await assert.rejects(api.refreshTokens());
  assert.equal(box.ended, 0);
  assert.equal(box.session.userId, 2);
});

test('request: a 401 that a refresh cannot fix ends the session as rejected', async () => {
  const reasons = [];
  const box = { session };
  const replies = [
    () => json(401, { error: 'invalid_token' }),
    () => json(400, { error: 'invalid_grant', error_description: 'Invalid refresh token' }),
  ];
  const api = createApi({
    baseUrl: 'https://api.test/api',
    clientId: 'app',
    clientSecret: 'secret',
    getSession: () => box.session,
    setSession: (s) => (box.session = s),
    onSessionEnded: (reason) => reasons.push(reason),
    fetch: async () => replies.shift()(),
  });
  await assert.rejects(api.request('/users/1'), { message: 'Invalid refresh token' });
  assert.deepEqual(reasons, ['rejected']);
});

test('request: a 401 again after a successful refresh ends the session as rejected', async () => {
  const reasons = [];
  const box = { session };
  const replies = [
    () => json(401),
    () => json(200, { access_token: 'new', refresh_token: 'r2', userId: 1 }),
    () => json(401, { error: 'invalid_token' }),
  ];
  const api = createApi({
    baseUrl: 'https://api.test/api',
    clientId: 'app',
    clientSecret: 'secret',
    getSession: () => box.session,
    setSession: (s) => (box.session = s),
    onSessionEnded: (reason) => reasons.push(reason),
    fetch: async () => replies.shift()(),
  });
  await assert.rejects(api.request('/users/1'), { status: 401 });
  assert.deepEqual(reasons, ['rejected']);
});

test('request: a 401 with no refresh token ends the session as rejected', async () => {
  const reasons = [];
  const box = { session: { ...session, refresh_token: undefined } };
  const api = createApi({
    baseUrl: 'https://api.test/api',
    clientId: 'app',
    clientSecret: 'secret',
    getSession: () => box.session,
    setSession: (s) => (box.session = s),
    onSessionEnded: (reason) => reasons.push(reason),
    fetch: async () => json(401),
  });
  await assert.rejects(api.request('/users/1'), { status: 401 });
  assert.deepEqual(reasons, ['rejected']);
});

test('request: a refresh that fails on the network or a 5xx keeps the session', async () => {
  for (const failRefresh of [() => Promise.reject(new TypeError('offline')), () => json(503)]) {
    const reasons = [];
    const box = { session };
    const replies = [() => json(401), failRefresh];
    const api = createApi({
      baseUrl: 'https://api.test/api',
      clientId: 'app',
      clientSecret: 'secret',
      getSession: () => box.session,
      setSession: (s) => (box.session = s),
      onSessionEnded: (reason) => reasons.push(reason),
      fetch: async () => replies.shift()(),
    });
    await assert.rejects(api.request('/users/1'));
    assert.deepEqual(reasons, []);
  }
});

test('request: other errors, a plain 403 included, keep the session', async () => {
  const reasons = [];
  const replies = [() => json(403, { message: 'Forbidden' }), () => json(404), () => json(500)];
  const api = createApi({
    baseUrl: 'https://api.test/api',
    clientId: 'app',
    clientSecret: 'secret',
    getSession: () => session,
    setSession: () => {},
    onSessionEnded: (reason) => reasons.push(reason),
    fetch: async () => replies.shift()(),
  });
  for (let i = 0; i < 3; i++) await assert.rejects(api.request('/booking/1'));
  assert.deepEqual(reasons, []);
});

test('refreshTokens: a 408 or a 429 from the refresh keeps the session', async () => {
  for (const status of [408, 429]) {
    const reasons = [];
    const api = createApi({
      baseUrl: 'https://api.test/api',
      clientId: 'app',
      clientSecret: 'secret',
      getSession: () => session,
      setSession: () => {},
      onSessionEnded: (reason) => reasons.push(reason),
      fetch: async () => json(status, { error: 'later' }),
    });
    await assert.rejects(api.refreshTokens(), { status });
    assert.deepEqual(reasons, []);
  }
});
