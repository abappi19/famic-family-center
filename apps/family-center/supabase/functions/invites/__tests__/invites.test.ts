// oxlint-disable-next-line import/no-unassigned-import -- swaps the database for PGlite
import '@famic/center/__tests__/setup-db';

import { describe, expect, it, vi } from 'vitest';

import { app } from '@famic/center/__tests__/app.fixture';
import { call, signUp } from '@famic/center/__tests__/api.fixture';

import { createHandler } from '../../_shared/handler';
import { routes } from '../routes';

vi.mock('../../_shared/runtime', () => ({ waitUntil: (work: Promise<unknown>) => void work }));

const handler = createHandler(routes, { waitUntil: (work) => void work });
let ip = 0;
const fn = async (method: string, path: string, token?: string) => {
  const res = await handler(
    new Request(`http://edge.test/functions/v1${path}`, {
      method,
      headers: {
        'cf-connecting-ip': `10.8.${ip >> 8}.${ip++ & 255}`,
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
    }),
  );
  return { status: res.status, body: (await res.json()) as Record<string, any> };
};

describe('invites function', () => {
  it('serves every /invites route of the center', () => {
    const wanted = (app.routes as { method: string; path: string }[])
      .filter((r) => r.path.startsWith('/invites') && !['OPTIONS', 'ALL'].includes(r.method))
      .map((r) => `${r.method} ${r.path.replace(/(?<=.)\/$/, '')}`)
      .sort();
    expect(routes.map((r) => `${r.method} ${r.path}`).sort()).toEqual(wanted);
  });

  it('previews without a session, and joining needs one', async () => {
    const owner = await signUp('own');
    const family = (await call('POST', '/families', { token: owner.token, body: { name: 'Home' } }))
      .body.family;
    const invite = (await call('POST', `/families/${family.id}/invites`, { token: owner.token }))
      .body.invite;

    const preview = await fn('GET', `/invites/${invite.code}`);
    expect(preview.status).toBe(200);
    expect(preview.body.family).toEqual({ id: family.id, name: 'Home', memberCount: 1 });
    expect((await fn('POST', `/invites/${invite.code}`)).status).toBe(401);

    const joiner = await signUp('join');
    const joined = await fn('POST', `/invites/${invite.code}`, joiner.token);
    expect(joined.body).toEqual({ familyId: family.id, status: 'pending' });
    // The code is used up.
    expect((await fn('GET', `/invites/${invite.code}`)).status).toBeGreaterThanOrEqual(400);
  });

  it('previews a locked invite as emailLocked and keeps it from another account', async () => {
    const owner = await signUp('lock');
    const family = (await call('POST', '/families', { token: owner.token, body: { name: 'L' } }))
      .body.family;
    const invite = (
      await call('POST', `/families/${family.id}/invites`, {
        token: owner.token,
        body: { email: 'kid@example.com' },
      })
    ).body.invite;

    const preview = await fn('GET', `/invites/${invite.code}`);
    expect(preview.body.emailLocked).toBe(true);
    expect(JSON.stringify(preview.body)).not.toContain('kid@example.com');
    const other = await signUp('other');
    const wrong = await fn('POST', `/invites/${invite.code}`, other.token);
    expect(wrong).toMatchObject({ status: 403, body: { code: 'invite-email' } });
    expect((await fn('GET', `/invites/${invite.code}`)).status).toBe(200);
  });

  it('refuses an unknown code', async () => {
    const res = await fn('GET', '/invites/NOSUCHCODE');
    expect(res.status).toBe(404);
  });
});
