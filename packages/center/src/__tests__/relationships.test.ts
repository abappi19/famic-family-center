import { describe, expect, it } from 'vitest';

import { canView } from '../services/sharing-policy.service';
import { call, joinFamily } from './api.fixture';
import { policy, setBirthdate, sharingFamily, yearsAgo } from './sharing.fixture';

describe('relationships', () => {
  it('lets an admin or either person propose them, and stores the reverse', async () => {
    const { base, b, c, d, relate } = await sharingFamily();
    expect((await relate(c.user.id, d.user.id, 'sibling', b.token)).status).toBe(403);
    expect((await relate(b.user.id, c.user.id, 'parent', b.token)).status).toBe(200);
    const { body } = await call('GET', base, { token: c.token });
    expect(body.relationships).toContainEqual(
      expect.objectContaining({ userId: c.user.id, kind: 'child', accepted: false }),
    );
    expect(body.relationships).toContainEqual(
      expect.objectContaining({ userId: b.user.id, kind: 'parent', accepted: true }),
    );
  });

  it('keeps the label the proposer chose, on their side only', async () => {
    const { base, b, d } = await sharingFamily();
    const res = await call('PUT', base, {
      token: d.token,
      body: { userId: b.user.id, otherId: d.user.id, kind: 'spouse', label: 'Wife' },
    });
    expect(res.status).toBe(200);
    const { body } = await call('GET', base, { token: d.token });
    expect(body.relationships).toContainEqual(
      expect.objectContaining({ userId: b.user.id, otherId: d.user.id, label: 'Wife' }),
    );
    expect(body.relationships).toContainEqual(
      expect.objectContaining({ userId: d.user.id, otherId: b.user.id, label: null }),
    );
  });

  it('stores the word the accepting side picks for the proposer, on the proposer’s row', async () => {
    const { base, b, d } = await sharingFamily();
    const link = (label: string) =>
      call('PUT', base, {
        token: d.token,
        body: { userId: b.user.id, otherId: d.user.id, kind: 'child', label },
      });
    await link('Daughter');
    await call('PATCH', base, { token: b.token, body: { otherId: d.user.id, label: 'Mom' } });
    const { body } = await call('GET', base, { token: d.token });
    expect(body.relationships).toContainEqual(
      expect.objectContaining({ userId: d.user.id, otherId: b.user.id, label: 'Mom' }),
    );
  });

  it('fills in Husband for an older app that accepts Wife without a word', async () => {
    const { base, b, d } = await sharingFamily();
    await call('PUT', base, {
      token: d.token,
      body: { userId: b.user.id, otherId: d.user.id, kind: 'spouse', label: 'Wife' },
    });
    expect(
      (await call('PATCH', base, { token: b.token, body: { otherId: d.user.id } })).status,
    ).toBe(200);
    const { body } = await call('GET', base, { token: d.token });
    expect(body.relationships).toContainEqual(
      expect.objectContaining({ userId: d.user.id, otherId: b.user.id, label: 'Husband' }),
    );
    expect(body.relationships).toContainEqual(
      expect.objectContaining({ userId: b.user.id, label: 'Wife', accepted: true }),
    );
  });

  it('counts a confirmed parent’s new word for their child under 13 as accepted', async () => {
    const { a, c, base } = await sharingFamily();
    await setBirthdate(a.token, yearsAgo(9), c.user.id);
    await call('PUT', base, {
      token: a.token,
      body: { userId: c.user.id, otherId: a.user.id, kind: 'child', label: 'Daughter' },
    });
    expect(await canView(a.user.id, c.user.id, 'media')).toBe(true);
  });

  it('grants nothing until the other person accepts', async () => {
    const { a, d, relate, accept } = await sharingFamily();
    await relate(a.user.id, d.user.id, 'spouse');
    expect(await canView(a.user.id, d.user.id, 'media')).toBe(false);
    expect(await canView(a.user.id, d.user.id, 'presence')).toBe(false);

    // An admin declaring themselves parent of an adult can't take over their birthdate or sharing.
    await relate(a.user.id, d.user.id, 'parent');
    expect((await setBirthdate(a.token, yearsAgo(8), d.user.id)).status).toBe(404);
    const off = {
      sharerId: d.user.id,
      viewerId: a.user.id,
      category: 'screenTime',
      access: 'auto',
    };
    expect((await policy(a.token, off)).status).toBe(404);
    expect((await accept(a.token, a.user.id, d.user.id)).status).toBe(403);

    expect((await accept(d.token, a.user.id)).status).toBe(200);
    expect(await canView(a.user.id, d.user.id, 'presence')).toBe(true);
  });

  it('lets a confirmed parent accept a second parent for a child under 13', async () => {
    const { a, c, d, relate, accept } = await sharingFamily();
    await setBirthdate(a.token, yearsAgo(9), c.user.id);
    await relate(d.user.id, c.user.id, 'parent');
    await accept(d.token, c.user.id);
    expect(await canView(d.user.id, c.user.id, 'media')).toBe(false);
    expect((await accept(a.token, d.user.id, c.user.id)).status).toBe(200);
    expect(await canView(d.user.id, c.user.id, 'media')).toBe(true);
  });

  it('lets either person remove a link, but not a child under 13', async () => {
    const { a, b, c, base } = await sharingFamily();
    const pair = { userId: a.user.id, otherId: c.user.id };
    expect((await call('DELETE', base, { token: c.token, body: pair })).status).toBe(403);
    const spouses = { userId: a.user.id, otherId: b.user.id };
    expect((await call('DELETE', base, { token: b.token, body: spouses })).status).toBe(200);
    expect(await canView(b.user.id, a.user.id, 'presence')).toBe(false);
  });

  it('forgets links and choices when a member leaves, so rejoining starts fresh', async () => {
    const { familyId, base, a, b } = await sharingFamily();
    await policy(b.token, { viewerId: a.user.id, category: 'media', access: 'off' });
    await call('DELETE', `/families/${familyId}/members/${b.user.id}`, { token: b.token });
    await joinFamily(a.token, familyId, b);

    expect(await canView(a.user.id, b.user.id, 'presence')).toBe(false);
    const { body } = await call('GET', base, { token: a.token });
    expect(body.relationships.some((r: any) => r.userId === b.user.id)).toBe(false);
  });

  it('keeps a child under 13 from leaving on their own', async () => {
    const { familyId, a, c } = await sharingFamily();
    const leave = (token: string) =>
      call('DELETE', `/families/${familyId}/members/${c.user.id}`, { token });
    expect((await leave(c.token)).status).toBe(403);
    expect((await leave(a.token)).status).toBe(200);
    expect(await canView(a.user.id, c.user.id, 'presence')).toBe(false);
  });
});
