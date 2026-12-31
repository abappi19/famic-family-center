import { describe, expect, it } from 'vitest';

import { canView } from '../services/sharing-policy.service';
import { call } from './api.fixture';
import { makeFamily } from './family.fixture';
import { policy, setBirthdate, sharingFamily, yearsAgo } from './sharing.fixture';

describe('sharing policies', () => {
  it('shares everything with a spouse by default, and keeps presence locked', async () => {
    const { a, b } = await sharingFamily();
    expect(await canView(b.user.id, a.user.id, 'media')).toBe(true);
    const off = { viewerId: b.user.id, access: 'off' };
    expect((await policy(a.token, { ...off, category: 'presence' })).status).toBe(409);
    expect((await policy(a.token, { ...off, category: 'media' })).status).toBe(200);
    expect(await canView(b.user.id, a.user.id, 'media')).toBe(false);
    expect(await canView(b.user.id, a.user.id, 'presence')).toBe(true);
  });

  it('shares nothing with an unrelated member, and nothing with strangers', async () => {
    const { b, c } = await sharingFamily();
    const { members } = await makeFamily(1);
    expect(await canView(c.user.id, b.user.id, 'presence')).toBe(false);
    expect(await canView(members[0]!.user.id, b.user.id, 'presence')).toBe(false);
  });

  it('puts a child under 13 in their parents’ hands', async () => {
    const { a, b, c } = await sharingFamily();
    await setBirthdate(a.token, yearsAgo(9), c.user.id);
    expect(await canView(a.user.id, c.user.id, 'media')).toBe(true);

    const off = { viewerId: a.user.id, category: 'appDetail', access: 'off' };
    expect((await policy(c.token, off)).status).toBe(403);
    expect((await policy(a.token, { ...off, sharerId: c.user.id })).status).toBe(200);
    expect(await canView(a.user.id, c.user.id, 'appDetail')).toBe(false);
    // An older app's "Time per app" switch is App usage now.
    expect(await canView(a.user.id, c.user.id, 'appUsage')).toBe(false);

    const read = await call('GET', `/sharing/policies?sharerId=${c.user.id}`, { token: a.token });
    expect(read.body.ageBand).toBe('under13');
    // b is not linked to c as a parent here, so c's settings are none of b's business.
    const other = await call('GET', `/sharing/policies?sharerId=${c.user.id}`, { token: b.token });
    expect(other.status).toBe(404);
  });

  it('gives a teen the reduced defaults, under their control', async () => {
    const { a, c } = await sharingFamily();
    await setBirthdate(a.token, yearsAgo(15), c.user.id);
    expect(await canView(a.user.id, c.user.id, 'screenTime')).toBe(true);
    // App usage lists each app, so it starts off for a teen's parent, for old and new apps alike.
    expect(await canView(a.user.id, c.user.id, 'appUsage')).toBe(false);
    expect(await canView(a.user.id, c.user.id, 'appDetail')).toBe(false);
    expect(await canView(a.user.id, c.user.id, 'media')).toBe(false);

    const { body } = await call('GET', '/sharing/policies', { token: c.token });
    const presence = body.policies.find(
      (p: any) => p.viewerId === a.user.id && p.category === 'presence',
    );
    expect(presence).toMatchObject({ access: 'auto', locked: true, editable: false });

    const off = { viewerId: a.user.id, category: 'screenTime', access: 'off' };
    expect((await policy(c.token, off)).status).toBe(200);
    expect(await canView(a.user.id, c.user.id, 'screenTime')).toBe(false);
    expect((await policy(a.token, { ...off, sharerId: c.user.id, access: 'auto' })).status).toBe(
      403,
    );
  });

  it('stores an "ask me" choice and reads it back, but only on or off for expenses', async () => {
    const { a, b } = await sharingFamily();
    expect(
      (await policy(a.token, { viewerId: b.user.id, category: 'media', access: 'approval' }))
        .status,
    ).toBe(200);
    // Approval is not auto, so the expense gate (and anything auto-only) treats it as not visible.
    expect(await canView(b.user.id, a.user.id, 'media')).toBe(false);

    const { body } = await call('GET', '/sharing/policies', { token: a.token });
    const media = body.policies.find(
      (p: any) => p.viewerId === b.user.id && p.category === 'media',
    );
    expect(media.access).toBe('approval');

    expect(
      (await policy(a.token, { viewerId: b.user.id, category: 'expenses', access: 'approval' }))
        .status,
    ).toBe(422);
  });

  it('drops a parent’s under-13 choices once the child turns 13', async () => {
    const { a, c } = await sharingFamily();
    await setBirthdate(a.token, yearsAgo(9), c.user.id);
    const off = { sharerId: c.user.id, viewerId: a.user.id, access: 'off' };
    await policy(a.token, { ...off, category: 'screenTime' });
    expect(await canView(a.user.id, c.user.id, 'screenTime')).toBe(false);

    await setBirthdate(a.token, yearsAgo(13), c.user.id);
    expect(await canView(a.user.id, c.user.id, 'screenTime')).toBe(true);
  });

  it('tells an asker how the member answers them', async () => {
    const { a, b, d } = await sharingFamily();
    const spouse = await call('GET', `/sharing/access?sharerId=${b.user.id}`, { token: a.token });
    expect(spouse.body.access).toMatchObject({ presence: 'auto', location: 'auto' });
    const stranger = await call('GET', `/sharing/access?sharerId=${d.user.id}`, { token: a.token });
    expect(stranger.body.access).toMatchObject({ presence: 'off', location: 'off' });
  });
});
