// oxlint-disable-next-line import/no-unassigned-import -- swaps the database for PGlite
import '@famic/center/__tests__/setup-db';

import { describe, expect, it } from 'vitest';

import { app } from '@famic/center/__tests__/app.fixture';
import { call } from '@famic/center/__tests__/api.fixture';
import { makeFamily } from '@famic/center/__tests__/family.fixture';
import { ETAG_ROUTES } from '@famic/center/utils/etag.util';

import { createHandler } from '../../_shared/handler';
import { routes } from '../routes';

const handler = createHandler(routes, { waitUntil: (work) => void work });
let ip = 0;
const fn = async (
  method: string,
  path: string,
  options: { token?: string; body?: unknown } = {},
) => {
  const res = await handler(
    new Request(`http://edge.test/functions/v1${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        'cf-connecting-ip': `10.7.${ip >> 8}.${ip++ & 255}`,
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
  );
  return { status: res.status, body: (await res.json()) as Record<string, any> };
};

describe('sharing function', () => {
  it('serves every /sharing route of the center, with its ETag paths', () => {
    const wanted = (app.routes as { method: string; path: string }[])
      .filter((r) => r.path.startsWith('/sharing') && !['OPTIONS', 'ALL'].includes(r.method))
      .map((r) => `${r.method} ${r.path.replace(/(?<=.)\/$/, '')}`)
      .sort();
    expect(routes.map((r) => `${r.method} ${r.path}`).sort()).toEqual(wanted);
    const paths = new Set(routes.map((r) => r.path));
    for (const etag of ETAG_ROUTES) if (etag.startsWith('/sharing')) expect(paths).toContain(etag);
  });

  it('needs a session', async () => {
    for (const [method, path] of [
      ['GET', '/sharing/policies'],
      ['PUT', '/sharing/birthdate'],
    ] as const)
      expect((await fn(method, path)).status).toBe(401);
  });

  it('sets a policy and reads it and the access back like the center', async () => {
    const { members } = await makeFamily(2);
    const [a, b] = members as [(typeof members)[0], (typeof members)[0]];
    expect(
      (
        await fn('PUT', '/sharing/policies', {
          token: a.token,
          body: { viewerId: b.user.id, category: 'location', access: 'auto' },
        })
      ).body,
    ).toEqual({ ok: true });
    const mine = await fn('GET', '/sharing/policies', { token: a.token });
    expect(mine.body).toEqual((await call('GET', '/sharing/policies', { token: a.token })).body);
    const query = `?sharerId=${a.user.id}`;
    const access = await fn('GET', `/sharing/access${query}`, { token: b.token });
    expect(access.status).toBe(200);
    expect(access.body).toEqual(
      (await call('GET', `/sharing/access${query}`, { token: b.token })).body,
    );
    expect(
      (await fn('PUT', '/sharing/birthdate', { token: a.token, body: { birthdate: '1990-05-01' } }))
        .body,
    ).toEqual({ ok: true });
  });

  it('refuses a bad body and a missing sharerId', async () => {
    const { members } = await makeFamily(1);
    const token = members[0]!.token;
    expect(
      (await fn('PUT', '/sharing/policies', { token, body: { category: 'nope' } })).status,
    ).toBe(400);
    expect((await fn('GET', '/sharing/access', { token })).status).toBe(400);
  });
});
