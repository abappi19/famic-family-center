import { describe, expect, it } from 'vitest';

import { setDrivers } from '../drivers';
import { call, joinFamily, registerDevice, signUp } from './api.fixture';

async function family() {
  const owner = await signUp('own');
  const created = await call('POST', '/families', { token: owner.token, body: { name: 'F' } });
  return { owner, familyId: created.body.family.id as string };
}

const membership = async (token: string) => (await call('GET', '/me', { token })).body.membership;

describe('why somebody has no family', () => {
  it('says removed, in the 401 code, in the signed-out signal and in GET /me', async () => {
    const { owner, familyId } = await family();
    const kid = await signUp('kid');
    const device = await registerDevice(kid.token);
    await joinFamily(owner.token, familyId, kid);
    expect((await membership(kid.token)).status).toBe('accepted');
    const sent: [string, object][] = [];
    setDrivers({ publish: { publish: (topic, message) => sent.push([topic, message]) } });

    await call('DELETE', `/families/${familyId}/members/${kid.user.id}`, { token: owner.token });
    await new Promise((r) => setTimeout(r, 50));

    const gone = await call('GET', '/me', { token: kid.token });
    expect(gone.status).toBe(401);
    expect(gone.body.code).toBe('removed');
    expect(sent).toContainEqual([
      `d:${device.id}`,
      expect.objectContaining({ type: 'signed-out', reason: 'removed' }),
    ]);
  });

  it('says left, and family_deleted', async () => {
    const { owner, familyId } = await family();
    const a = await signUp('a');
    const b = await signUp('b');
    await joinFamily(owner.token, familyId, a);
    await joinFamily(owner.token, familyId, b);

    await call('DELETE', `/families/${familyId}/members/${a.user.id}`, { token: a.token });
    expect((await call('GET', '/me', { token: a.token })).body.code).toBe('left');

    await call('DELETE', `/families/${familyId}`, { token: owner.token });
    expect((await call('GET', '/me', { token: b.token })).body.code).toBe('family_deleted');
  });

  it('shows a join request as pending, then accepted or rejected', async () => {
    const { owner, familyId } = await family();
    const yes = await signUp('yes');
    const no = await signUp('no');
    for (const who of [yes, no]) {
      const invite = await call('POST', `/families/${familyId}/invites`, { token: owner.token });
      await call('POST', `/invites/${invite.body.invite.code}`, { token: who.token });
    }
    expect(await membership(yes.token)).toMatchObject({ status: 'pending', familyId });

    await call('PATCH', `/families/${familyId}/members/${yes.user.id}`, {
      token: owner.token,
      body: { status: 'active' },
    });
    await call('DELETE', `/families/${familyId}/members/${no.user.id}`, { token: owner.token });
    expect((await membership(yes.token)).status).toBe('accepted');
    // The refused person keeps their session and reads the answer.
    expect(await membership(no.token)).toMatchObject({ status: 'rejected', familyId });
  });
});

describe('invite lookup', () => {
  it('reads valid, used and expired', async () => {
    const { owner, familyId } = await family();
    const joiner = await signUp('j');
    const invite = await call('POST', `/families/${familyId}/invites`, { token: owner.token });
    const code = invite.body.invite.code as string;
    const preview = (await call('GET', `/invites/${code}`)).body;
    expect(preview).toMatchObject({
      status: 'valid',
      family: { id: familyId, name: 'F', memberCount: 1 },
      inviter: { fullName: owner.user.fullName, avatar: 0, avatarHash: null },
      expiresAt: expect.any(String),
    });

    await call('POST', `/invites/${code}`, { token: joiner.token });
    const used = await call('GET', `/invites/${code}`);
    expect(used.status).toBe(404);
    expect(used.body.code).toBe('invite-used');
    expect((await call('GET', '/invites/NOSUCHCODE2')).body.code).toBe('invite-expired');
  });
});
