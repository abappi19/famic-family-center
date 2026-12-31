import { ADMIN_API_PREFIX } from '@famic/shared';
import { describe, expect, it } from 'vitest';

import { app } from './app.fixture';

const preflight = (path: string, origin: string) =>
  app.handle(
    new Request(`http://famic.test${path}`, {
      method: 'OPTIONS',
      headers: {
        origin,
        'access-control-request-method': 'PATCH',
        'access-control-request-headers': 'authorization, content-type, x-famic-admin',
      },
    }),
  );

describe('admin CORS', () => {
  it("lets famic's site and the dev server through the preflight", async () => {
    for (const origin of ['https://famic.axonpack.dev', 'http://127.0.0.1:8081']) {
      const response = await preflight(`${ADMIN_API_PREFIX}/settings`, origin);
      expect(response.status).toBe(204);
      expect(response.headers.get('access-control-allow-origin')).toBe(origin);
      expect(response.headers.get('access-control-allow-headers')).toContain('x-famic-admin');
    }
  });

  it('refuses any other origin', async () => {
    const response = await preflight(`${ADMIN_API_PREFIX}/settings`, 'https://evil.example');
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('sets the origin on real responses, and leaves the rest of the API to the core', async () => {
    const meta = await app.handle(
      new Request(`http://famic.test${ADMIN_API_PREFIX}/meta`, {
        headers: { origin: 'http://127.0.0.1:8081' },
      }),
    );
    expect(meta.headers.get('access-control-allow-origin')).toBe('http://127.0.0.1:8081');

    const core = await preflight('/families', 'https://famic.axonpack.dev');
    expect(core.headers.get('access-control-allow-headers')).not.toContain('x-famic-admin');
  });
});
