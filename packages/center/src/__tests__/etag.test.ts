import { afterEach, describe, expect, it, vi } from 'vitest';

import { etagFor } from '../utils/etag.util';
import { app } from './app.fixture';
import { registerDevice, signUp } from './api.fixture';

const get = (path: string, token?: string, ifNoneMatch?: string) =>
  app.handle(
    new Request(`http://famic.test${path}`, {
      headers: {
        'cf-connecting-ip': '10.8.0.1',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(ifNoneMatch ? { 'if-none-match': ifNoneMatch } : {}),
      },
    }),
  );

describe('etag', () => {
  it('tags a body by its content', () => {
    expect(etagFor({ a: 1 })).toBe(etagFor({ a: 1 }));
    expect(etagFor({ a: 1 })).not.toBe(etagFor({ a: 2 }));
    expect(etagFor({ a: 1 })).toMatch(/^W\/"[\w-]{16}"$/);
  });

  it('answers a repeat GET with 304 and no body, and a changed body with 200', async () => {
    const { token } = await signUp('etag');
    await registerDevice(token);
    for (const path of ['/me', '/devices', '/families']) {
      const first = await get(path, token);
      expect(first.status).toBe(200);
      expect(first.headers.get('cache-control')).toBe('private, no-cache');
      const etag = first.headers.get('etag')!;
      expect(etag).toMatch(/^W\//);
      expect(await first.json()).toBeTruthy();

      const again = await get(path, token, etag);
      expect(again.status).toBe(304);
      expect(await again.text()).toBe('');
      expect(again.headers.get('etag')).toBe(etag);
      // The wall of headers goes on a 304 as well.
      expect(again.headers.get('x-content-type-options')).toBe('nosniff');

      expect((await get(path, token, 'W/"stale"')).status).toBe(200);
    }
  });

  it('never tags a write or an endpoint off the list, and keeps the unauthenticated 401', async () => {
    const { token } = await signUp('etag2');
    expect((await get('/envelopes', token)).headers.get('etag')).toBeNull();
    expect((await get('/me')).status).toBe(401);
  });

  it('sets Cache-Control on health', async () => {
    const response = await get('/health');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('etag')).toBeNull();
  });

  it('caches a good GIF answer for five minutes, and no error', async () => {
    const { token } = await signUp('etag3');
    expect((await get('/gifs/trending', token)).headers.get('cache-control')).toBeNull();
    process.env.GIPHY_API_KEY = 'gk';
    vi.stubGlobal('fetch', async () => Response.json({ data: [], pagination: { total_count: 0 } }));
    const ok = await get('/gifs/trending', token);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toBe('private, max-age=300');
  });
});

afterEach(() => {
  delete process.env.GIPHY_API_KEY;
  vi.unstubAllGlobals();
});
