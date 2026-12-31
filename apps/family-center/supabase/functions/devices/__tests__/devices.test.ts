import { beforeEach, describe, expect, it, vi } from 'vitest';

import { setDrivers } from '@famic/center/drivers/index';
import { memoryKv } from '@famic/center/drivers/kv/memory-kv.driver';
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
const countPrekeys = vi.fn(async (_id: string) => 7);
vi.mock('@famic/center/services/device-keys.service', () => ({
  countPrekeys: (id: string) => countPrekeys(id),
  addPrekeys: async (_id: string, keys: unknown[]) => keys.length,
  rotateSignedPrekey: async () => {},
  setPushToken: async () => {},
  setPushMode: async () => {},
}));
vi.mock('@famic/center/services/device-registration.service', () => ({
  listDevices: async () => [{ id: 'd1' }],
  registerDevice: async () => ({ id: 'd1' }),
  removeDevice: async () => {},
  renameDevice: async () => {},
  setDeviceDetails: async () => {},
}));

setDrivers({ kv: memoryKv });
routes = (await import('../routes')).routes;
const handle = createHandler(routes);

const ID = '11111111-1111-4111-8111-111111111111';
const signedIn = { user: { id: 'u1', username: 'ann' }, sessionId: 's1', deviceId: ID };
let ip = 0;
const call = (method: string, path: string, json?: unknown) =>
  handle(
    new Request(`http://edge.test${path}`, {
      method,
      headers: {
        'cf-connecting-ip': `10.2.0.${ip++}`,
        authorization: 'Bearer t',
        ...(json === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: json === undefined ? undefined : JSON.stringify(json),
    }),
  );

beforeEach(() => {
  process.env.TRUST_PROXY = 'cloudflare';
  authenticate.mockReset().mockResolvedValue(signedIn);
});

it('has the ETag route under the same string', () => {
  const have = new Set(routes.map((r) => `${r.method} ${r.path}`));
  expect(ETAG_ROUTES.has('/devices') && have.has('GET /devices')).toBe(true);
});

describe('devices', () => {
  it('needs a token', async () => {
    authenticate.mockRejectedValue(status(401, { error: 'Sign in again' }));
    expect((await call('GET', '/devices')).status).toBe(401);
  });

  it('lists devices with an ETag and a 304 on a repeat', async () => {
    const first = await call('GET', '/devices');
    expect(await first.json()).toEqual({ devices: [{ id: 'd1' }] });
    const again = await handle(
      new Request('http://edge.test/devices', {
        headers: {
          authorization: 'Bearer t',
          'cf-connecting-ip': '10.2.9.9',
          'if-none-match': first.headers.get('etag')!,
        },
      }),
    );
    expect(again.status).toBe(304);
  });

  it('counts prekeys only for the own device', async () => {
    const own = await call('GET', `/devices/${ID}/prekeys`);
    expect(await own.json()).toEqual({ count: 7 });
    const other = await call('GET', '/devices/22222222-2222-4222-8222-222222222222/prekeys');
    expect(other.status).toBe(403);
    expect(await other.json()).toEqual({ error: 'Only that device can change its keys' });
  });

  it('answers 409 to a rename from a session with no device', async () => {
    authenticate.mockResolvedValue({ ...signedIn, deviceId: null });
    const res = await call('PUT', `/devices/${ID}/name`, { name: 'Kitchen' });
    expect(res.status).toBe(409);
  });

  it('refuses a bad body with 400', async () => {
    expect((await call('PUT', `/devices/${ID}/name`, {})).status).toBe(400);
  });

  it('serves every device sub-route', () => {
    const have = routes.map((r) => `${r.method} ${r.path}`);
    for (const key of [
      'POST /devices',
      'DELETE /devices/:id',
      'PUT /devices/:id/details',
      'PUT /devices/:id/name',
      'GET /devices/:id/prekeys',
      'POST /devices/:id/prekeys',
      'PUT /devices/:id/push-token',
      'PATCH /devices/:id/push-token',
      'PUT /devices/:id/signed-prekey',
    ])
      expect(have).toContain(key);
  });
});
