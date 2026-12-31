import { describe, expect, it, vi } from 'vitest';

import { setDrivers } from '@famic/center/drivers/index';
import { memoryKv } from '@famic/center/drivers/kv/memory-kv.driver';

import { createHandler, type Info, type Route } from '../../_shared/handler';

vi.mock('@famic/center/db/client', () => ({ db: {}, sql: null }));
vi.mock('@famic/center/services/center-settings.service', () => ({
  loadSettings: async () => ({}),
  settingsNow: () => ({}),
  isAllowedOrigin: () => false,
}));
vi.mock('@famic/center/services/health.service', () => ({
  health: async () => ({ ok: true }),
}));

type Handler = (request: Request, info?: Info) => Promise<Response>;
type Served = { routes: Route[]; options: { wrap: (h: Handler) => Handler } };
let served: Served | undefined;
vi.mock('../../_shared/runtime', () => ({
  endpoints: { api: 'https://center.test/functions/v1/api' },
  serve: (routes: Route[], options: Served['options']) => (served = { routes, options }),
  waitUntil: (work: Promise<unknown>) => void work,
}));

setDrivers({ kv: memoryKv });
await import('../index');
const { routes, options } = served!;
const handle = options.wrap(createHandler(routes));

describe('the api router', () => {
  it('serves every function’s routes, each once', () => {
    const strings = routes.map((r) => `${r.method} ${r.path}`);
    expect(new Set(strings).size).toBe(strings.length);
    for (const s of [
      'GET /health',
      'GET /famic-center',
      'POST /auth/login',
      'POST /envelopes',
      'GET /families',
      'GET /admin/api/v1/settings',
      'POST /v1/realtime/token',
      'GET /calls/ice-servers',
    ])
      expect(strings).toContain(s);
  });

  it('answers under its own name and under the older function names', async () => {
    for (const path of [
      '/functions/v1/api/health',
      '/functions/v1/health',
      '/api/health',
      '/health',
    ])
      expect((await handle(new Request(`http://edge.test${path}`))).status).toBe(200);
  });

  it('adds the admin panel’s CORS on admin paths only', async () => {
    const preflight = (path: string) =>
      handle(
        new Request(`http://edge.test/functions/v1/api${path}`, {
          method: 'OPTIONS',
          headers: {
            origin: 'http://localhost:8081',
            'access-control-request-method': 'POST',
            'access-control-request-headers': 'x-famic-admin',
          },
        }),
      );
    const admin = await preflight('/admin/api/v1/claim');
    expect(admin.headers.get('access-control-allow-headers')).toContain('x-famic-admin');
    const other = await preflight('/families');
    expect(other.headers.get('access-control-allow-headers') ?? '').not.toContain('x-famic-admin');
  });
});
