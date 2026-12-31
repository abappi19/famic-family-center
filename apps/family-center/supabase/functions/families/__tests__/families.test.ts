// oxlint-disable-next-line import/no-unassigned-import -- swaps the database for PGlite
import '@famic/center/__tests__/setup-db';

import { describe, expect, it, vi } from 'vitest';

import { app } from '@famic/center/__tests__/app.fixture';
import { call, signUp } from '@famic/center/__tests__/api.fixture';
import { makeFamily } from '@famic/center/__tests__/family.fixture';
import { ETAG_ROUTES } from '@famic/center/utils/etag.util';

import { createHandler } from '../../_shared/handler';
import { routes } from '../routes';

vi.mock('../../_shared/runtime', () => ({ waitUntil: (work: Promise<unknown>) => void work }));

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
        'cf-connecting-ip': `10.9.${ip >> 8}.${ip++ & 255}`,
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
  );
  return { status: res.status, body: (await res.json()) as Record<string, any> };
};

describe('families function', () => {
  it('serves every /families route of the center except sync, expenses and todos', () => {
    const wanted = (app.routes as { method: string; path: string }[])
      .filter(
        (r) =>
          r.path.startsWith('/families') &&
          !/\/(sync|expenses|todos)(\/|$)/.test(r.path) &&
          r.method !== 'OPTIONS' &&
          r.method !== 'ALL',
      )
      .map((r) => `${r.method} ${r.path.replace(/(?<=.)\/$/, '')}`)
      .sort();
    expect(routes.map((r) => `${r.method} ${r.path}`).sort()).toEqual(wanted);
  });

  it('keeps the paths the ETag table lists', () => {
    const paths = new Set(routes.map((r) => r.path));
    for (const etag of ETAG_ROUTES) if (etag.startsWith('/families')) expect(paths).toContain(etag);
  });

  it('needs a session', async () => {
    for (const [method, path] of [
      ['GET', '/families'],
      ['POST', '/families'],
      ['GET', '/families/x/members'],
      ['PUT', '/families/x/owner'],
    ] as const) {
      const res = await fn(method, path);
      expect(res.status).toBe(401);
    }
  });

  it('creates, lists, renames and answers like the center', async () => {
    const owner = await signUp('own');
    const created = await fn('POST', '/families', {
      token: owner.token,
      body: { name: 'Home' },
    });
    expect(created.status).toBe(200);
    expect(created.body.family).toMatchObject({ name: 'Home', role: 'admin' });
    const id = created.body.family.id as string;

    const list = await fn('GET', '/families', { token: owner.token });
    expect(list.body).toEqual((await call('GET', '/families', { token: owner.token })).body);
    const detail = await fn('GET', `/families/${id}`, { token: owner.token });
    expect(detail.body).toEqual(
      (await call('GET', `/families/${id}`, { token: owner.token })).body,
    );

    const patched = await fn('PATCH', `/families/${id}`, {
      token: owner.token,
      body: { name: 'Flat' },
    });
    expect(patched.body.family.name).toBe('Flat');
    const members = await fn('GET', `/families/${id}/members`, { token: owner.token });
    expect(members.body.members).toHaveLength(1);
  });

  it('runs invites, members, owner, devices and relationships', async () => {
    const { familyId, members } = await makeFamily(2);
    const [admin, other] = members as [(typeof members)[0], (typeof members)[0]];
    const base = `/families/${familyId}`;

    const invite = await fn('POST', `${base}/invites`, { token: admin.token });
    expect(invite.status).toBe(200);
    const code = invite.body.invite.code as string;
    expect((await fn('GET', `${base}/invites`, { token: admin.token })).body.invites).toHaveLength(
      1,
    );
    expect((await fn('DELETE', `${base}/invites/${code}`, { token: admin.token })).body).toEqual({
      ok: true,
    });

    expect((await fn('GET', `${base}/devices`, { token: other.token })).body).toEqual({
      devices: [],
    });
    const pair = { userId: admin.user.id, otherId: other.user.id };
    expect(
      (
        await fn('PUT', `${base}/relationships`, {
          token: admin.token,
          body: { ...pair, kind: 'spouse' },
        })
      ).body,
    ).toEqual({ ok: true });
    const rels = await fn('GET', `${base}/relationships`, { token: other.token });
    expect(rels.body.relationships.length).toBeGreaterThan(0);
    expect(rels.body).toEqual(
      (await call('GET', `${base}/relationships`, { token: other.token })).body,
    );
    expect(
      (await fn('DELETE', `${base}/relationships`, { token: admin.token, body: pair })).body,
    ).toEqual({ ok: true });

    expect(
      (
        await fn('PATCH', `${base}/members/${other.user.id}`, {
          token: admin.token,
          body: { role: 'admin' },
        })
      ).body,
    ).toEqual({ ok: true });
    expect(
      (await fn('PUT', `${base}/owner`, { token: admin.token, body: { userId: other.user.id } }))
        .body,
    ).toEqual({ ok: true });
    expect(
      (await fn('DELETE', `${base}/members/${admin.user.id}`, { token: admin.token })).body,
    ).toEqual({
      ok: true,
    });
  });

  it('lets a pending member withdraw their own request, and no one else’s', async () => {
    const { familyId, members } = await makeFamily(1);
    const [admin] = members as [(typeof members)[0]];
    const [a, b] = [await signUp('pendinga'), await signUp('pendingb')];
    for (const joiner of [a, b]) {
      const invite = await call('POST', `/families/${familyId}/invites`, { token: admin.token });
      await call('POST', `/invites/${invite.body.invite.code}`, { token: joiner.token });
    }

    const others = await fn('DELETE', `/families/${familyId}/members/${b.user.id}`, {
      token: a.token,
    });
    expect(others.status).toBe(404);
    const own = await fn('DELETE', `/families/${familyId}/members/${a.user.id}`, {
      token: a.token,
    });
    expect(own).toMatchObject({ status: 200, body: { ok: true } });
    const detail = await fn('GET', `/families/${familyId}`, { token: admin.token });
    expect(detail.body.pending.map((m: { id: string }) => m.id)).toEqual([b.user.id]);
  });

  it('lets only the owner grant or revoke admin, as the center does', async () => {
    const { familyId, members } = await makeFamily(3);
    const [owner, a, b] = members as [
      (typeof members)[0],
      (typeof members)[0],
      (typeof members)[0],
    ];
    const role = (as: typeof owner, to: typeof owner, r: string) =>
      fn('PATCH', `/families/${familyId}/members/${to.user.id}`, {
        token: as.token,
        body: { role: r },
      });
    expect((await role(owner, a, 'admin')).status).toBe(200);
    expect((await role(a, b, 'child')).status).toBe(200);
    expect((await role(a, b, 'admin')).status).toBe(403);
    expect((await role(a, owner, 'member')).status).toBe(403);
    expect((await role(owner, owner, 'member')).status).toBe(409);
    expect((await role(b, a, 'member')).status).toBe(403);
    expect((await role(owner, a, 'member')).status).toBe(200);
  });

  it('gives the center errors', async () => {
    const { familyId, members } = await makeFamily(2);
    const [admin, other] = members as [(typeof members)[0], (typeof members)[0]];
    const base = `/families/${familyId}`;
    // A member is not an admin.
    expect((await fn('GET', `${base}/invites`, { token: other.token })).status).toBe(403);
    // Only the owner hands the family over.
    const handOver = await fn('PUT', `${base}/owner`, {
      token: other.token,
      body: { userId: other.user.id },
    });
    expect(handOver.body).toEqual({ error: 'Only the owner can hand the family over' });
    // Bad body, bad id.
    expect((await fn('PATCH', base, { token: admin.token, body: {} })).status).toBe(400);
    expect((await fn('GET', '/families/not-a-uuid', { token: admin.token })).status).toBe(400);
    expect((await fn('GET', `${base}/sync`, { token: admin.token })).status).toBe(404);
  });
});
