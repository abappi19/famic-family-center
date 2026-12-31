import { afterEach, describe, expect, it } from 'vitest';

import { app } from './app.fixture';

afterEach(() => {
  delete process.env.FAMIC_CRON_SECRET;
});

const post = (headers: Record<string, string> = {}) =>
  app.handle(new Request('http://famic.test/internal/retention', { method: 'POST', headers }));

const health = (protocol: string) =>
  app.handle(
    new Request('http://famic.test/health', { headers: { 'x-famic-protocol': protocol } }),
  );

describe('retention endpoint and protocol header', () => {
  it('runs retention only with the cron secret', async () => {
    expect((await post({ authorization: 'Bearer anything' })).status).toBe(404);
    process.env.FAMIC_CRON_SECRET = 'cron-secret';
    expect((await post()).status).toBe(404);
    expect((await post({ authorization: 'Bearer wrong' })).status).toBe(404);
    const ran = await post({ authorization: 'Bearer cron-secret' });
    expect(ran.status).toBe(200);
    expect(await ran.json()).toMatchObject({ ok: true });
  });

  it('accepts the protocol it speaks and refuses others', async () => {
    expect((await health('1')).status).toBe(200);
    expect((await health('2')).status).toBe(426);
    const preflight = await app.handle(
      new Request('http://famic.test/health', {
        method: 'OPTIONS',
        headers: {
          origin: 'https://famic.axonpack.dev',
          'access-control-request-method': 'GET',
          'access-control-request-headers': 'x-famic-protocol',
        },
      }),
    );
    expect(preflight.headers.get('access-control-allow-headers')).toContain('x-famic-protocol');
  });
});
