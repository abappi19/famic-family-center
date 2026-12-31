import { beforeEach, describe, expect, it, vi } from 'vitest';

import { setDrivers } from '@famic/center/drivers/index';
import { memoryKv } from '@famic/center/drivers/kv/memory-kv.driver';
import { ROUTE_BUDGETS } from '@famic/center/services/rate-budget.const';
import { status } from '@famic/center/utils/http-error.util';

import { createHandler, type Route } from '../../_shared/handler';

let routes: Route[] = [];
vi.mock('../../_shared/runtime', () => ({
  serve: (list: Route[]) => (routes = list),
  endpoints: {},
}));
vi.mock('@famic/center/db/client', () => ({ db: {}, sql: null }));
const settings = { linkPreviews: true };
vi.mock('@famic/center/services/center-settings.service', () => ({
  loadSettings: async () => ({}),
  settingsNow: () => settings,
  isAllowedOrigin: () => false,
}));
const authenticate = vi.fn();
vi.mock('@famic/center/services/session.service', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  authenticate: (token?: string) => authenticate(token),
}));

const createLinkRequest = vi.fn();
const waitForLinkRequest = vi.fn();
const approveLinkRequest = vi.fn(async (..._args: unknown[]) => {});
vi.mock('@famic/center/services/link-request.service', () => ({
  createLinkRequest: (b: unknown) => createLinkRequest(b),
  waitForLinkRequest: (...a: unknown[]) => waitForLinkRequest(...a),
  approveLinkRequest: (...a: unknown[]) => approveLinkRequest(...a),
}));

setDrivers({ kv: memoryKv });
routes = (await import('../routes')).routes;
const handle = createHandler(routes);

let ip = 0;
const call = (method: string, path: string, json?: unknown, headers: Record<string, string> = {}) =>
  handle(
    new Request(`http://edge.test${path}`, {
      method,
      headers: {
        'cf-connecting-ip': `10.3.${Math.floor(ip / 250)}.${ip++ % 250}`,
        ...(json === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
      body: json === undefined ? undefined : JSON.stringify(json),
    }),
  );
const bearer = { authorization: 'Bearer t' };
const signedIn = { user: { id: 'u1', username: 'ann' }, sessionId: 's1', deviceId: 'd1' };

const ID = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  process.env.TRUST_PROXY = 'cloudflare';
  authenticate.mockReset().mockResolvedValue(signedIn);
  createLinkRequest.mockReset().mockResolvedValue({ id: ID });
  waitForLinkRequest.mockReset();
});

it('has every link-requests budget it serves under the same string (events is left out)', () => {
  const have = new Set(routes.map((r) => `${r.method} ${r.path}`));
  const keys = Object.keys(ROUTE_BUDGETS).filter((k) => k.includes('/link-requests'));
  for (const key of keys.filter((k) => !k.endsWith('/events'))) expect(have, key).toContain(key);
});

describe('link-requests', () => {
  it('creates a request with no token, platform defaulting to null', async () => {
    const publicKey = 'k'.repeat(44);
    const res = await call('POST', '/link-requests', { name: 'Tablet', publicKey });
    expect(res.status).toBe(200);
    expect(createLinkRequest).toHaveBeenCalledWith({ name: 'Tablet', publicKey, platform: null });
    expect(authenticate).not.toHaveBeenCalled();
  });

  it('refuses a bad create body with 400', async () => {
    expect((await call('POST', '/link-requests', {})).status).toBe(400);
  });

  it('reads once, or long-polls with ?wait=1', async () => {
    const row = {
      name: 'Tablet',
      platform: null,
      createdAt: new Date(0),
      expiresAt: new Date(1000),
      sealed: null,
    };
    waitForLinkRequest.mockResolvedValue(row);
    const res = await call('GET', `/link-requests/${ID}`);
    expect(await res.json()).toEqual({
      name: 'Tablet',
      platform: null,
      createdAt: '1970-01-01T00:00:00.000Z',
      expiresAt: '1970-01-01T00:00:01.000Z',
      sealed: null,
    });
    expect(waitForLinkRequest).toHaveBeenLastCalledWith(ID, 0);
    await call('GET', `/link-requests/${ID}?wait=1`);
    expect(waitForLinkRequest).toHaveBeenLastCalledWith(ID, undefined);
  });

  it('passes a missing request through as 404', async () => {
    waitForLinkRequest.mockRejectedValue(status(404, { error: 'No such link' }));
    expect((await call('GET', `/link-requests/${ID}`)).status).toBe(404);
  });

  it('approves only with a token and a registered device', async () => {
    authenticate.mockRejectedValue(status(401, { error: 'Sign in again' }));
    expect(
      (await call('POST', `/link-requests/${ID}/approve`, { publicKey: 'k' }, bearer)).status,
    ).toBe(401);
    authenticate.mockResolvedValue({ ...signedIn, deviceId: null });
    expect(
      (await call('POST', `/link-requests/${ID}/approve`, { publicKey: 'k' }, bearer)).status,
    ).toBe(409);
    authenticate.mockResolvedValue(signedIn);
    const ok = await call('POST', `/link-requests/${ID}/approve`, { publicKey: 'k' }, bearer);
    expect(await ok.json()).toEqual({ ok: true });
    expect(approveLinkRequest).toHaveBeenCalledWith(ID, 'k', signedIn.user, 'd1');
  });

  it('has no events stream', async () => {
    expect((await call('GET', `/link-requests/${ID}/events`)).status).toBe(404);
  });
});
