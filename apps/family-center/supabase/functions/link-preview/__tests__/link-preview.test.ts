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

const fetchLinkPreview = vi.fn();
class PreviewError extends Error {
  constructor(
    message: string,
    readonly blocked = false,
  ) {
    super(message);
  }
}
vi.mock('@famic/center/services/link-preview.service', () => ({
  fetchLinkPreview: (url: string) => fetchLinkPreview(url),
  PreviewError,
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

beforeEach(() => {
  process.env.TRUST_PROXY = 'cloudflare';
  settings.linkPreviews = true;
  authenticate.mockReset().mockResolvedValue(signedIn);
  fetchLinkPreview.mockReset();
});

const get = (url = 'https://example.com') =>
  call('GET', `/link-preview?url=${encodeURIComponent(url)}`, undefined, bearer);

describe('link-preview', () => {
  it('spends the preview budget under the same string', () => {
    expect(ROUTE_BUDGETS['GET /link-preview']).toBeDefined();
    expect(routes.map((r) => `${r.method} ${r.path}`)).toContain('GET /link-preview');
  });

  it('needs a token', async () => {
    authenticate.mockRejectedValue(status(401, { error: 'Sign in again' }));
    expect((await get()).status).toBe(401);
  });

  it('returns the preview with a one-hour private cache', async () => {
    fetchLinkPreview.mockResolvedValue({ title: 'Hi' });
    const res = await get();
    expect(await res.json()).toEqual({ title: 'Hi' });
    expect(res.headers.get('cache-control')).toBe('private, max-age=3600');
  });

  it('answers 403 when the center has previews off', async () => {
    settings.linkPreviews = false;
    expect((await get()).status).toBe(403);
  });

  it('maps a blocked link to 400 and any other failure to 502, with no cache header', async () => {
    fetchLinkPreview.mockRejectedValue(new PreviewError('That link is not allowed', true));
    const blocked = await get();
    expect(blocked.status).toBe(400);
    expect(blocked.headers.get('cache-control')).toBeNull();
    fetchLinkPreview.mockRejectedValue(new Error('boom'));
    const bad = await get();
    expect(bad.status).toBe(502);
    expect(await bad.json()).toEqual({ error: 'That link could not be read' });
  });

  it('refuses a missing url with 400', async () => {
    expect((await call('GET', '/link-preview', undefined, bearer)).status).toBe(400);
  });
});
