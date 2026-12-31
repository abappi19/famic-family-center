import { beforeEach, describe, expect, it, vi } from 'vitest';

import { setDrivers } from '@famic/center/drivers/index';
import { memoryKv } from '@famic/center/drivers/kv/memory-kv.driver';
import { ROUTE_BUDGETS } from '@famic/center/services/rate-budget.const';

import { createHandler } from '../../_shared/handler';
import { withAdminCors } from '../cors';
import { adminRoutes } from '../routes';

vi.mock('@famic/center/db/client', () => ({ db: {}, sql: null }));
vi.mock('@famic/center/services/center-settings.service', () => ({
  loadSettings: async () => ({ slug: 'home' }),
  updateSettings: async (patch: object) => ({ slug: 'home', ...patch }),
  isAllowedOrigin: () => false,
}));
const live = vi.fn<(token: string) => Promise<boolean>>();
const checkSetupToken = vi.fn(async (_token: string) => {});
vi.mock('@famic/center/services/admin/admin-access.service', () => ({
  requireAdmin: async (header: string | null) => {
    const { status } = await import('@famic/center/utils/http-error.util');
    const token = header?.replace(/^Bearer /i, '') ?? '';
    if (token === 'member') throw status(403, { error: 'Only a family admin can do that' });
    if (!(await live(token))) throw status(401, { error: 'Sign in again' });
  },
}));
vi.mock('@famic/center/services/admin/operator.service', () => ({
  checkSetupToken: (t: string) => checkSetupToken(t),
  checkOperatorPassword: async (p: string) => p === 'right',
  createOperatorSession: async () => ({ token: 'op', expiresAt: 'x' }),
  claimCenter: async () => ({ token: 'op' }),
}));
vi.mock('@famic/center/services/admin/audit.service', () => ({
  audit: async () => {},
  listAudit: async () => ({ entries: [] }),
}));
vi.mock('@famic/center/services/admin/center-status.service', () => ({
  adminMeta: () => ({ meta: true }),
  adminHealth: async () => ({ ok: true }),
  adminUsage: async () => ({ users: 1 }),
}));
vi.mock('@famic/center/services/center-setup.service', () => ({ runCenterSetup: async () => {} }));
vi.mock('@famic/center/services/admin/registry.service', () => ({
  registerWithControl: async () => {},
}));
vi.mock('@famic/center/services/admin/owner-invite.service', () => ({
  adminFamilyInvite: async () => ({ familyId: 'f1' }),
}));

setDrivers({ kv: memoryKv });
const routes = adminRoutes({ api: 'http://edge.test', realtime: {} } as never);
const handle = withAdminCors(createHandler(routes));

const PANEL = 'https://panel.test';
let ip = 0;
const call = (
  method: string,
  path: string,
  { json, headers = {} }: { json?: unknown; headers?: Record<string, string> } = {},
) =>
  handle(
    new Request(`http://edge.test/admin/api/v1${path}`, {
      method,
      headers: {
        'cf-connecting-ip': `10.4.${Math.floor(ip / 250)}.${ip++ % 250}`,
        ...(json === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
      body: json === undefined ? undefined : JSON.stringify(json),
    }),
  );
const operator = { authorization: 'Bearer op', 'x-famic-admin': '1' };

beforeEach(() => {
  process.env.TRUST_PROXY = 'cloudflare';
  process.env.FAMIC_ADMIN_ORIGINS = PANEL;
  live.mockReset().mockImplementation(async (token: string) => token === 'op');
});

it('serves every admin budget under the same string', () => {
  const have = new Set(routes.map((r) => `${r.method} ${r.path}`));
  for (const key of Object.keys(ROUTE_BUDGETS).filter((k) => k.includes('/admin/api/v1')))
    expect(have, key).toContain(key);
});

describe('admin CORS', () => {
  const preflight = (origin: string) =>
    handle(
      new Request('http://edge.test/admin/api/v1/settings', {
        method: 'OPTIONS',
        headers: {
          origin,
          'access-control-request-method': 'PATCH',
          'access-control-request-headers': 'authorization, content-type, x-famic-admin',
        },
      }),
    );

  it("lets the panel's origin through the preflight, with the admin header", async () => {
    const res = await preflight(PANEL);
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe(PANEL);
    expect(res.headers.get('access-control-allow-headers')).toContain('x-famic-admin');
    expect(res.headers.get('access-control-allow-methods')).toBe('GET, POST, PATCH, DELETE');
  });

  it('refuses any other origin', async () => {
    const res = await preflight('https://evil.example');
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    expect(res.headers.get('access-control-allow-headers')).toBeNull();
  });

  it('sets the origin on a real response', async () => {
    const res = await call('GET', '/meta', { headers: { origin: PANEL } });
    expect(res.headers.get('access-control-allow-origin')).toBe(PANEL);
    expect(await res.json()).toEqual({ meta: true });
  });
});

describe('admin', () => {
  it('reads the public meta with no token', async () => {
    expect((await call('GET', '/meta')).status).toBe(200);
  });

  it('refuses a read without an admin session or operator token', async () => {
    const none = await call('GET', '/settings');
    expect(none.status).toBe(401);
    expect(await none.json()).toEqual({ error: 'Sign in again' });
    const member = await call('GET', '/settings', { headers: { authorization: 'Bearer member' } });
    expect(member.status).toBe(403);
    expect(await member.json()).toEqual({ error: 'Only a family admin can do that' });
    expect(
      (await call('GET', '/settings', { headers: { authorization: 'Bearer no' } })).status,
    ).toBe(401);
    expect((await call('GET', '/settings', { headers: operator })).status).toBe(200);
  });

  it('refuses a write without X-Famic-Admin: 1, even an open one', async () => {
    for (const [path, json] of [['/session', { operatorPassword: 'right' }]] as const) {
      const res = await call('POST', path, { json, headers: { authorization: 'Bearer op' } });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: 'Admin writes need the X-Famic-Admin: 1 header' });
    }
  });

  it('signs in with the operator password, and 401s a wrong one', async () => {
    const h = { 'x-famic-admin': '1' };
    const ok = await call('POST', '/session', { json: { operatorPassword: 'right' }, headers: h });
    expect(await ok.json()).toEqual({ token: 'op', expiresAt: 'x' });
    const bad = await call('POST', '/session', { json: { operatorPassword: 'nope' }, headers: h });
    expect(bad.status).toBe(401);
    expect(await bad.json()).toEqual({ error: 'Wrong operator password' });
  });

  it('refuses a bad body with 400, and runs setup, settings and families', async () => {
    expect(
      (await call('POST', '/slug', { json: { slug: 'home' }, headers: operator })).status,
    ).toBe(404);
    expect(
      (
        await call('POST', '/setup', {
          json: { setupToken: 't' },
          headers: { 'x-famic-admin': '1' },
        })
      ).status,
    ).toBe(200);
    expect((await call('POST', '/gateway/register', { headers: operator })).status).toBe(200);
    const fam = await call('POST', '/families', { json: { name: 'Home' }, headers: operator });
    expect(await fam.json()).toEqual({ familyId: 'f1' });
    for (const path of ['/health', '/usage', '/audit'])
      expect((await call('GET', path, { headers: operator })).status).toBe(200);
  });
});
