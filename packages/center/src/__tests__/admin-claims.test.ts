import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';

import { db } from '../db/client';
import { familyMembers, users } from '../db/schema';
import { joinActive } from '../services/family.service';
import { admin, SETUP_TOKEN } from './admin.fixture';
import { call, signUp } from './api.fixture';
import { googleToken, useFakeGoogle } from './google.fixture';

useFakeGoogle();

/** A password-era member: in the family, no Google account. */
async function member(name: string, role: 'admin' | 'member' | 'child' = 'member') {
  const m = await signUp(name);
  await joinActive(familyId, m.user.id);
  await db.update(familyMembers).set({ role }).where(eq(familyMembers.userId, m.user.id));
  return m;
}

const claims = (body: Record<string, unknown>) =>
  admin('POST', '/claims', { body: { setupToken: SETUP_TOKEN, ...body } });

const claimCode = async (userId: string) => (await claims({ userId })).body.invite.code as string;

const google = (sub: string, invite?: string) =>
  call('POST', '/auth/google', {
    body: { idToken: googleToken({ sub, email: `${sub}@example.com` }), invite },
  });

let familyId: string;
let owner: Awaited<ReturnType<typeof signUp>>;

beforeAll(async () => {
  const reserved = await admin('POST', '/families', {
    body: { name: 'Rahman', setupToken: SETUP_TOKEN },
  });
  owner = await signUp('asad');
  await call('POST', `/invites/${reserved.body.invite.code}`, { token: owner.token });
  familyId = reserved.body.familyId;
});

describe('POST /admin/api/v1/claims (the deploy CLI)', () => {
  it('lists members with no Google account, never children, and refuses a wrong token', async () => {
    const kid = await member('kid', 'child');
    const linked = await member('linked');
    await db.update(users).set({ googleSub: 'sub-linked' }).where(eq(users.id, linked.user.id));

    const wrong = await admin('POST', '/claims', { body: { setupToken: 'nope' } });
    expect(wrong.status).toBe(401);

    const list = await claims({});
    expect(list.status).toBe(200);
    const ids = list.body.members.map((m: { id: string }) => m.id);
    expect(list.body.members).toContainEqual({
      id: owner.user.id,
      fullName: owner.user.fullName,
      role: 'admin',
    });
    expect(ids).not.toContain(kid.user.id);
    expect(ids).not.toContain(linked.user.id);
    expect(list.body.invite).toBeUndefined();

    const forKid = await claims({ userId: kid.user.id });
    expect(forKid.status).toBe(404);
  });

  it('makes a claim link the join page shows as the member signing in', async () => {
    const made = await claims({ userId: owner.user.id });
    expect(made.status).toBe(200);
    expect(made.body.invite.link).toContain(`&i=${made.body.invite.code}`);

    const preview = await call('GET', `/invites/${made.body.invite.code}`);
    expect(preview.body).toMatchObject({
      family: { id: familyId, name: 'Rahman' },
      claim: { fullName: owner.user.fullName },
    });
    expect(preview.body.inviter).toBeUndefined();
  });
});

describe('signing in with a claim code', () => {
  it('gives the member the Google account, keeping their family and role, once', async () => {
    const rina = await member('rina', 'admin');
    const code = await claimCode(rina.user.id);

    const signedIn = await google('sub-rina', code);
    expect(signedIn.status).toBe(200);
    expect(signedIn.body.user).toMatchObject({
      id: rina.user.id,
      googleSub: 'sub-rina',
      email: 'sub-rina@example.com',
    });

    const accepted = await call('POST', `/invites/${code}`, { token: signedIn.body.token });
    expect(accepted.body).toEqual({ familyId, status: 'active' });
    const [row] = await db
      .select({ role: familyMembers.role, status: familyMembers.status })
      .from(familyMembers)
      .where(eq(familyMembers.userId, rina.user.id));
    expect(row).toEqual({ role: 'admin', status: 'active' });

    // Spent: another Google account signing in with it is just someone new (this center is open).
    const reused = await google('sub-someone-else', code);
    expect(reused.body.user.id).not.toBe(rina.user.id);
    // And the member signs in with their Google account from now on.
    expect((await google('sub-rina')).body.user.id).toBe(rina.user.id);
  });

  it('refuses a member who already has a Google account', async () => {
    const sam = await member('sam');
    const code = await claimCode(sam.user.id);
    await db.update(users).set({ googleSub: 'sub-sam' }).where(eq(users.id, sam.user.id));

    const taken = await google('sub-not-sam', code);
    expect(taken.status).toBe(409);
  });

  it('gives a Google account that already has its own account here 403 invite-email', async () => {
    const lina = await member('lina');
    const code = await claimCode(lina.user.id);
    const other = await google('sub-own-account');
    expect(other.status).toBe(200);

    const refused = await google('sub-own-account', code);
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe('invite-email');
    // Someone else's session can't spend it either, and the member is untouched.
    const accept = await call('POST', `/invites/${code}`, { token: other.body.token });
    expect(accept.status).toBe(403);
    const [row] = await db.select().from(users).where(eq(users.id, lina.user.id));
    expect(row!.googleSub).toBeNull();
  });
});
