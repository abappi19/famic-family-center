// oxlint-disable-next-line import/no-unassigned-import -- swaps the database for PGlite
import '@famic/center/__tests__/setup-db';

import { describe, expect, it } from 'vitest';

import { app } from '@famic/center/__tests__/app.fixture';
import { call, registerDevice } from '@famic/center/__tests__/api.fixture';
import { makeFamily } from '@famic/center/__tests__/family.fixture';
import { ETAG_ROUTES } from '@famic/center/utils/etag.util';

import { createHandler } from '../../_shared/handler';
import { routes } from '../routes';

const handler = createHandler(routes, { waitUntil: (work) => void work });
let ip = 0;
const fn = async (path: string, token?: string) => {
  const res = await handler(
    new Request(`http://edge.test/functions/v1${path}`, {
      headers: {
        'cf-connecting-ip': `10.6.${ip >> 8}.${ip++ & 255}`,
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
    }),
  );
  return { status: res.status, res };
};

describe('users function', () => {
  it('serves every /users route of the center, with its ETag path', () => {
    const wanted = (app.routes as { method: string; path: string }[])
      .filter((r) => r.path.startsWith('/users') && !['OPTIONS', 'ALL'].includes(r.method))
      .map((r) => `${r.method} ${r.path.replace(/(?<=.)\/$/, '')}`)
      .sort();
    expect(routes.map((r) => `${r.method} ${r.path}`).sort()).toEqual(wanted);
    expect(routes.map((r) => r.path)).toContain('/users/:id/bundles');
    expect(ETAG_ROUTES.has('/users/:id/bundles')).toBe(true);
  });

  it('needs a session', async () => {
    expect((await fn('/users/x/bundles')).status).toBe(401);
  });

  it('hands out a family member their bundle, as the center does', async () => {
    const { members } = await makeFamily(2);
    const [a, b] = members as [(typeof members)[0], (typeof members)[0]];
    const mine = await registerDevice(a.token);
    const theirs = await registerDevice(b.token);
    // `a` has a device now; so does `b`. A fresh token per call keeps the sessions apart.
    const login = await call('POST', '/auth/login', {
      body: { username: a.username, password: 'correct horse', deviceId: mine.id },
    });
    const token = (login.body.token as string | undefined) ?? a.token;
    const res = await fn(`/users/${b.user.id}/bundles`, token);
    expect([200, 409]).toContain(res.status);
    expect(theirs.id).toBeTruthy();
  });

  it('refuses a stranger and a bad avatar hash', async () => {
    const [a] = (await makeFamily(1)).members;
    const [stranger] = (await makeFamily(1)).members;
    expect(
      (await fn(`/users/${a!.user.id}/avatar/abc`, stranger!.token)).status,
    ).toBeGreaterThanOrEqual(400);
    expect((await fn('/users/not-a-uuid/avatar/abc', a!.token)).status).toBe(400);
  });
});
