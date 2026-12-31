import { Type as t } from '@sinclair/typebox';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { setDrivers } from '@famic/center/drivers/index';
import { memoryKv } from '@famic/center/drivers/kv/memory-kv.driver';
import { attachmentParams } from '@famic/center/schemas/attachment.schema';
import { BUDGETS } from '@famic/center/services/rate-budget.const';
import { status } from '@famic/center/utils/http-error.util';

import { createHandler, route } from '../handler';

vi.mock('@famic/center/db/client', () => ({ db: {}, sql: null }));
vi.mock('@famic/center/services/center-settings.service', () => ({
  loadSettings: async () => ({}),
  isAllowedOrigin: (origin: string) => origin === 'https://famic.axonpack.dev',
}));
const authenticate = vi.fn();
vi.mock('@famic/center/services/session.service', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  authenticate: (token?: string) => authenticate(token),
}));

setDrivers({ kv: memoryKv });

const signedIn = { user: { id: 'u1', username: 'ann' }, sessionId: 's1', deviceId: null };
const signInAgain = () => Promise.reject(status(401, { error: 'Sign in again' }));

const after = vi.fn(async () => {});
const handle = createHandler(
  [
    route({
      method: 'POST',
      path: '/things/:id',
      body: t.Object({ name: t.String({ minLength: 1 }) }),
      handle: ({ params, body }) => ({ id: params.id, name: body.name }),
    }),
    route({
      method: 'GET',
      path: '/attachments/:id',
      params: attachmentParams,
      handle: ({ params }) => ({ id: params.id }),
    }),
    route({ method: 'GET', path: '/me', auth: true, handle: ({ auth }) => auth.user }),
    route({
      method: 'GET',
      path: '/invites/:code',
      handle: () => {
        throw status(404, { error: 'No such invite' });
      },
    }),
    route({
      method: 'GET',
      path: '/fail/:kind',
      handle: ({ params }) => {
        if (params.kind === 'http') throw status(409, { error: 'Taken' });
        if (params.kind === 'rate') throw status(429, { error: 'Slow down', retryAfter: 7 });
        if (params.kind === 'uuid') throw Object.assign(new Error('bad uuid'), { code: '22P02' });
        throw new Error('boom');
      },
    }),
  ],
  { after, waitUntil: (work) => void work },
);

let ip = 0;
const call = (method: string, path: string, init: RequestInit & { json?: unknown } = {}) =>
  handle(
    new Request(`http://edge.test${path}`, {
      method,
      ...init,
      headers: {
        'cf-connecting-ip': `10.0.0.${ip++}`,
        ...(init.json === undefined ? {} : { 'content-type': 'application/json' }),
        ...(init.headers as Record<string, string>),
      },
      body: init.json === undefined ? init.body : JSON.stringify(init.json),
    }),
  );

beforeEach(() => {
  process.env.TRUST_PROXY = 'cloudflare';
  authenticate.mockReset();
});

describe('routing and bodies', () => {
  it('answers a route with JSON and the security headers, with or without the gateway prefix', async () => {
    for (const path of ['/things/7', '/functions/v1/things/7/']) {
      const res = await call('POST', path, { json: { name: 'kettle', extra: true } });
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/json');
      expect(res.headers.get('x-frame-options')).toBe('DENY');
      expect(await res.json()).toEqual({ id: '7', name: 'kettle' });
    }
  });

  it('gives 404 for an unknown path or method', async () => {
    for (const [method, path] of [
      ['GET', '/nope'],
      ['GET', '/things/7'],
    ]) {
      const res = await call(method!, path!);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'No such endpoint' });
    }
  });

  it('refuses a body that fails its schema or is not JSON with 400', async () => {
    const invalid = await call('POST', '/things/7', { json: { name: '' } });
    expect(invalid.status).toBe(400);
    expect(JSON.parse(((await invalid.json()) as { error: string }).error)).toMatchObject({
      type: 'validation',
      on: 'body',
    });
    const broken = await call('POST', '/things/7', {
      body: '{nope',
      headers: { 'content-type': 'application/json' },
    });
    expect(broken.status).toBe(400);
    expect(await broken.json()).toEqual({ error: 'Bad Request' });
  });

  it('checks params against their schema', async () => {
    const id = '0b6c2a52-4d1e-4c35-9a53-3b0f8b1d2e7f';
    expect(await (await call('GET', `/attachments/${id}`)).json()).toEqual({ id });
    const bad = await call('GET', '/attachments/abc');
    expect(bad.status).toBe(400);
    expect(JSON.parse(((await bad.json()) as { error: string }).error)).toMatchObject({
      on: 'params',
    });
  });

  it('refuses a body over 2 MB before reading it', async () => {
    const res = await call('POST', '/things/7', {
      json: { name: 'x' },
      headers: { 'content-length': String(3 * 1024 * 1024) },
    });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: 'That request is too large' });
  });

  it('runs the after hook with the final status', async () => {
    after.mockClear();
    await call('GET', '/fail/http');
    expect(after).toHaveBeenCalledWith('GET', '/fail/http', 409);
  });
});

describe('errors', () => {
  it('maps thrown errors the way app.ts onError does', async () => {
    const http = await call('GET', '/fail/http');
    expect([http.status, await http.json()]).toEqual([409, { error: 'Taken' }]);
    const rate = await call('GET', '/fail/rate');
    expect(rate.status).toBe(429);
    expect(rate.headers.get('retry-after')).toBe('7');
    const uuid = await call('GET', '/fail/uuid');
    expect([uuid.status, await uuid.json()]).toEqual([400, { error: 'That id is not valid' }]);
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    const boom = await call('GET', '/fail/boom');
    expect([boom.status, await boom.json()]).toEqual([500, { error: 'Something went wrong' }]);
  });
});

describe('lockouts', () => {
  it('counts misses on a guessing route and then refuses the address', async () => {
    const pinned = { headers: { 'cf-connecting-ip': '10.9.0.1' } };
    for (let i = 0; i < BUDGETS['invite-miss-ip'].limit; i++)
      expect((await call('GET', `/invites/GUESS${i}`, pinned)).status).toBe(404);
    const locked = await call('GET', '/invites/GUESSX', pinned);
    expect(locked.status).toBe(429);
    expect(Number(locked.headers.get('retry-after'))).toBeGreaterThan(60);
  });
});

describe('gates', () => {
  it('gives 426 to an old client and to another protocol', async () => {
    process.env.MIN_CLIENT_VERSION = '2.0.0';
    const old = await call('GET', '/me', { headers: { 'x-famic-version': '1.9.0' } });
    delete process.env.MIN_CLIENT_VERSION;
    expect([old.status, await old.json()]).toEqual([
      426,
      { error: 'Update Famic to keep using it', minimum: '2.0.0' },
    ]);
    const protocol = await call('GET', '/me', { headers: { 'x-famic-protocol': '9' } });
    expect(protocol.status).toBe(426);
  });

  it('answers a preflight from an allowed origin with CORS and no body', async () => {
    const res = await call('OPTIONS', '/things/7', {
      headers: { origin: 'https://famic.axonpack.dev', 'access-control-request-method': 'POST' },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://famic.axonpack.dev');
    expect(res.headers.get('access-control-max-age')).toBe('86400');
    const other = await call('GET', '/fail/http', { headers: { origin: 'https://evil.test' } });
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
    expect(other.headers.get('vary')).toBe('Origin');
  });
});

describe('auth and ETags', () => {
  it('passes the bearer token and answers 401 for no session', async () => {
    authenticate.mockImplementation(signInAgain);
    const none = await call('GET', '/me', { headers: { authorization: 'Bearer old' } });
    expect([none.status, await none.json()]).toEqual([401, { error: 'Sign in again' }]);
    expect(authenticate).toHaveBeenCalledWith('old');
  });

  it('passes the public user and answers a repeat with 304', async () => {
    authenticate.mockResolvedValue(signedIn);
    const first = await call('GET', '/me', { headers: { authorization: 'Bearer good' } });
    expect(await first.json()).toEqual(signedIn.user);
    const etag = first.headers.get('etag')!;
    const again = await call('GET', '/me', {
      headers: { authorization: 'Bearer good', 'if-none-match': etag },
    });
    expect(again.status).toBe(304);
  });
});
