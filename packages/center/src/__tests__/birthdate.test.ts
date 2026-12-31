import { describe, expect, it } from 'vitest';

import { call } from './api.fixture';
import { policy, setBirthdate, sharingFamily, yearsAgo } from './sharing.fixture';

describe('birthdates', () => {
  it('treats a child with no birthdate as under 13 until a parent sets one', async () => {
    const { familyId, a, c, d } = await sharingFamily();
    const off = { viewerId: a.user.id, category: 'media', access: 'off' };
    expect((await setBirthdate(c.token, yearsAgo(30))).status).toBe(403);
    expect((await policy(c.token, off)).status).toBe(403);

    // The child role alone counts too, with no parent linked.
    await call('PATCH', `/families/${familyId}/members/${d.user.id}`, {
      token: a.token,
      body: { role: 'child' },
    });
    const read = await call('GET', '/sharing/policies', { token: d.token });
    expect(read.body.ageBand).toBe('under13');

    expect((await setBirthdate(a.token, yearsAgo(16), c.user.id)).status).toBe(200);
    expect((await policy(c.token, off)).status).toBe(200);
  });

  it('keeps a parent-set birthdate the parent’s, even after the child leaves', async () => {
    const { familyId, a, c } = await sharingFamily();
    await setBirthdate(a.token, yearsAgo(15), c.user.id);
    expect((await setBirthdate(c.token, yearsAgo(30))).status).toBe(403);
    await call('DELETE', `/families/${familyId}/members/${c.user.id}`, { token: c.token });
    expect((await setBirthdate(c.token, yearsAgo(30))).status).toBe(401);
  });

  it('never moves an adult, or a child into a younger age group', async () => {
    const { a, c, d, relate, accept } = await sharingFamily();
    await setBirthdate(a.token, yearsAgo(15), c.user.id);
    expect((await setBirthdate(a.token, yearsAgo(9), c.user.id)).status).toBe(403);
    expect((await setBirthdate(a.token, yearsAgo(16), c.user.id)).status).toBe(200);

    await setBirthdate(d.token, yearsAgo(30));
    await relate(a.user.id, d.user.id, 'parent');
    await accept(d.token, a.user.id);
    expect((await setBirthdate(a.token, yearsAgo(8), d.user.id)).status).toBe(403);
  });

  it('lets an adult set and fix their own birthdate, never in the future', async () => {
    const { a } = await sharingFamily();
    expect((await setBirthdate(a.token, yearsAgo(40))).status).toBe(200);
    expect((await setBirthdate(a.token, yearsAgo(41))).status).toBe(200);
    expect((await setBirthdate(a.token, yearsAgo(-1))).status).toBe(400);
  });
});
