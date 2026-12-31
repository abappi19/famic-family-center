import { beforeEach, describe, expect, it, vi } from 'vitest';

import { setDrivers } from '@famic/center/drivers/index';
import { memoryKv } from '@famic/center/drivers/kv/memory-kv.driver';
import { ROUTE_BUDGETS } from '@famic/center/services/rate-budget.const';
import { status } from '@famic/center/utils/http-error.util';
import { ETAG_ROUTES } from '@famic/center/utils/etag.util';

import { createHandler, type Route } from '../../_shared/handler';

let routes: Route[] = [];
vi.mock('../../_shared/runtime', () => ({
  serve: (list: Route[]) => (routes = list),
  endpoints: {},
}));
vi.mock('@famic/center/db/client', () => ({ db: {}, sql: null }));
vi.mock('@famic/center/services/center-settings.service', () => ({
  loadSettings: async () => ({}),
  isAllowedOrigin: () => false,
}));
const authenticate = vi.fn();
vi.mock('@famic/center/services/session.service', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  authenticate: (token?: string) => authenticate(token),
}));
const setAvatar = vi.fn();
vi.mock('@famic/center/services/avatar.service', () => ({
  setAvatar: (...args: unknown[]) => setAvatar(...args),
  removeAvatar: async () => ({ id: 'u1', username: 'ann', avatarHash: null }),
}));
vi.mock('@famic/center/services/device.service', () => ({
  findDevice: async (id: string) => ({ id, name: 'Phone' }),
  toPublicDevice: (device: object) => ({ ...device, public: true }),
}));
vi.mock('@famic/center/services/profile.service', () => ({
  updateProfile: async (id: string, body: object) => ({ id, ...body }),
  acceptPolicy: async () => ({ id: 'u1' }),
}));
vi.mock('@famic/center/services/phone.service', () => ({
  clearPhone: async () => {},
  verifyPhone: async () => ({}),
}));
vi.mock('@famic/center/services/account.service', () => ({
  deleteOwnAccount: async () => {
    throw status(403, { error: 'That’s not the Google account on this account' });
  },
  exportAccount: async () => ({}),
}));

setDrivers({ kv: memoryKv });
routes = (await import('../routes')).routes;
const handle = createHandler(routes);

const signedIn = { user: { id: 'u1', username: 'ann' }, sessionId: 's1', deviceId: 'd1' };
let ip = 0;
const call = (method: string, path: string, init: { json?: unknown; body?: FormData } = {}) =>
  handle(
    new Request(`http://edge.test${path}`, {
      method,
      headers: {
        'cf-connecting-ip': `10.1.0.${ip++}`,
        authorization: 'Bearer t',
        ...(init.json === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: init.json === undefined ? init.body : JSON.stringify(init.json),
    }),
  );

beforeEach(() => {
  process.env.TRUST_PROXY = 'cloudflare';
  authenticate.mockReset().mockResolvedValue(signedIn);
  setAvatar.mockReset().mockResolvedValue({ id: 'u1', username: 'ann', avatarHash: 'h' });
});

describe('route tables', () => {
  const have = new Set(routes.map((r) => `${r.method} ${r.path}`));
  it('has every /me budget and ETag route under the same string', () => {
    for (const key of Object.keys(ROUTE_BUDGETS).filter((k) => / \/me(\/|$)/.test(k)))
      expect(have, key).toContain(key);
    for (const path of [...ETAG_ROUTES].filter((p) => p === '/me'))
      expect(have).toContain(`GET ${path}`);
  });
});

describe('me', () => {
  it('needs a token', async () => {
    authenticate.mockRejectedValue(status(401, { error: 'Sign in again' }));
    const res = await call('GET', '/me');
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Sign in again' });
  });

  it('returns the user and the public device, with an ETag', async () => {
    const res = await call('GET', '/me');
    expect(res.status).toBe(200);
    expect(res.headers.get('etag')).toBeTruthy();
    expect(await res.json()).toEqual({
      user: signedIn.user,
      device: { id: 'd1', name: 'Phone', public: true },
    });
  });

  it('refuses a bad body with Elysia 400', async () => {
    const res = await call('PATCH', '/me', { json: {} });
    expect(res.status).toBe(400);
  });

  it('answers the backup key route 409 from a session with no device', async () => {
    authenticate.mockResolvedValue({ ...signedIn, deviceId: null });
    const res = await call('GET', '/me/backup-key');
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'Register this device first' });
  });

  it('passes a service error through', async () => {
    const res = await call('DELETE', '/me', { json: { idToken: 'a.b.c' } });
    expect(res.status).toBe(403);
  });

  it('clears the phone', async () => {
    const res = await call('DELETE', '/me/phone');
    expect(await res.json()).toEqual({ ok: true });
  });

  it('stores a multipart photo as sent, and 400s without one', async () => {
    const form = new FormData();
    form.append('photo', new File([new Uint8Array([1, 2, 3])], 'p.jpg', { type: 'image/jpeg' }));
    const ok = await call('PUT', '/me/avatar', { body: form });
    expect(ok.status).toBe(200);
    expect(setAvatar).toHaveBeenCalledWith('u1', new Uint8Array([1, 2, 3]));

    const none = await call('PUT', '/me/avatar', { body: new FormData() });
    expect(none.status).toBe(400);
    expect(((await none.json()) as { error: string }).error).toContain('photo');
  });
});
