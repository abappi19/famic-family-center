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

let providers: string[] = ['giphy'];
const searchGifs = vi.fn(async () => ({ results: [] }));
vi.mock('@famic/center/services/gif.service', () => ({
  configuredProviders: () => providers,
  searchGifs: (...a: unknown[]) => searchGifs(...(a as [])),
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
  providers = ['giphy'];
  authenticate.mockReset().mockResolvedValue(signedIn);
  searchGifs.mockClear();
});

it('has the gif budget and ETag routes under the same string', () => {
  const have = routes.map((r) => `${r.method} ${r.path}`);
  expect(have).toEqual(
    expect.arrayContaining(['GET /gifs/providers', 'GET /gifs/search', 'GET /gifs/trending']),
  );
  expect(ROUTE_BUDGETS['GET /gifs/search']).toEqual(['gifs']);
});

describe('gifs', () => {
  it('needs a token', async () => {
    authenticate.mockRejectedValue(status(401, { error: 'Sign in again' }));
    expect((await call('GET', '/gifs/providers')).status).toBe(401);
  });

  it('lists the providers with an ETag', async () => {
    const res = await call('GET', '/gifs/providers', undefined, bearer);
    expect(await res.json()).toEqual({ providers: ['giphy'] });
    expect(res.headers.get('etag')).toBeTruthy();
  });

  it('searches with the first provider and a five-minute private cache', async () => {
    const res = await call('GET', '/gifs/search?q=%20cat%20', undefined, bearer);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, max-age=300');
    expect(searchGifs).toHaveBeenCalledWith('giphy', 'u1', 'cat', '');
  });

  it('trends, and refuses an empty search with 400', async () => {
    expect((await call('GET', '/gifs/trending', undefined, bearer)).status).toBe(200);
    const empty = await call('GET', '/gifs/search?q=%20', undefined, bearer);
    expect(empty.status).toBe(400);
    expect(await empty.json()).toEqual({ error: 'Type something to search for' });
  });

  it('answers 404 when no provider is set up, with no cache header', async () => {
    providers = [];
    const res = await call('GET', '/gifs/trending', undefined, bearer);
    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control')).toBeNull();
  });
});
