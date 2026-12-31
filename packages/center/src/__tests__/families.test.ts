import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { db } from '../db/client';
import { devices } from '../db/schema';
import { DEVICE_STALE_MS } from '../services/family-directory.service';

import { call, joinFamily, registerDevice, signUp } from './api.fixture';

async function family() {
  const owner = await signUp('own');
  const created = await call('POST', '/families', {
    token: owner.token,
    body: { name: 'Rahmans', currency: 'bdt' },
  });
  return { owner, familyId: created.body.family.id as string };
}

async function invite(ownerToken: string, familyId: string) {
  const created = await call('POST', `/families/${familyId}/invites`, { token: ownerToken });
  return created.body.invite.code as string;
}

describe('families', () => {
  it('keeps each person in one family, and does not burn the invite of someone refused', async () => {
    const { owner, familyId } = await family();
    const second = await call('POST', '/families', {
      token: owner.token,
      body: { name: 'Again', currency: 'usd' },
    });
    expect(second.status).toBe(409);

    const other = await family();
    const code = await invite(other.owner.token, other.familyId);
    expect((await call('POST', `/invites/${code}`, { token: owner.token })).status).toBe(409);
    expect((await call('GET', `/invites/${code}`)).status).toBe(200);
    expect((await call('GET', '/families', { token: owner.token })).body.families).toEqual([
      expect.objectContaining({ id: familyId }),
    ]);
  });

  it('creates a family with the creator as an active admin', async () => {
    const { owner, familyId } = await family();
    const list = await call('GET', '/families', { token: owner.token });
    expect(list.body.families).toEqual([
      expect.objectContaining({ id: familyId, role: 'admin', status: 'active', currency: 'BDT' }),
    ]);
  });

  it('previews an invite without signing in; accepting waits for an admin', async () => {
    const { owner, familyId } = await family();
    await registerDevice(owner.token);
    const code = await invite(owner.token, familyId);
    const preview = await call('GET', `/invites/${code.toLowerCase()}`);
    expect(preview.body.family).toMatchObject({ name: 'Rahmans', memberCount: 1 });

    const joiner = await signUp('join');
    await registerDevice(joiner.token);
    const accepted = await call('POST', `/invites/${code}`, { token: joiner.token });
    expect(accepted.body).toEqual({ familyId, status: 'pending' });

    // Pending: no family access, not listed as a member, no devices handed out.
    expect((await call('GET', `/families/${familyId}`, { token: joiner.token })).status).toBe(404);
    const mine = await call('GET', '/families', { token: joiner.token });
    expect(mine.body.families[0].status).toBe('pending');
    const asAdmin = await call('GET', `/families/${familyId}`, { token: owner.token });
    expect(asAdmin.body.members).toHaveLength(1);
    expect(asAdmin.body.pending.map((m: { id: string }) => m.id)).toEqual([joiner.user.id]);
    // Only the owner's own device: none of the pending joiner's.
    expect(
      (await call('GET', `/families/${familyId}/devices`, { token: owner.token })).body.devices,
    ).toHaveLength(1);
    expect(
      (await call('GET', `/users/${joiner.user.id}/bundles`, { token: owner.token })).status,
    ).toBe(404);

    const approved = await call('PATCH', `/families/${familyId}/members/${joiner.user.id}`, {
      token: owner.token,
      body: { status: 'active' },
    });
    expect(approved.status).toBe(200);
    const detail = await call('GET', `/families/${familyId}`, { token: joiner.token });
    expect(detail.body.role).toBe('member');
    expect(detail.body.members).toHaveLength(2);
    expect(detail.body.pending).toEqual([]);
  });

  it('does not let a pending member be named on an expense', async () => {
    const { owner, familyId } = await family();
    const joiner = await signUp('wait');
    await call('POST', `/invites/${await invite(owner.token, familyId)}`, { token: joiner.token });
    const expense = await call('POST', `/families/${familyId}/expenses`, {
      token: owner.token,
      body: {
        description: 'Rice',
        amountCents: 500,
        currency: 'BDT',
        paidBy: owner.user.id,
        spentAt: new Date().toISOString(),
        split: [{ userId: owner.user.id }, { userId: joiner.user.id }],
      },
    });
    expect(expense.status).toBe(400);
  });

  it('uses an invite code once, and lets an admin revoke one', async () => {
    const { owner, familyId } = await family();
    const code = await invite(owner.token, familyId);
    await call('POST', `/invites/${code}`, { token: (await signUp('first')).token });
    expect(
      (await call('POST', `/invites/${code}`, { token: (await signUp('second')).token })).status,
    ).toBe(404);

    const other = await invite(owner.token, familyId);
    await call('DELETE', `/families/${familyId}/invites/${other}`, { token: owner.token });
    expect((await call('GET', `/invites/${other}`)).status).toBe(404);
  });

  it('lets an admin decline a request', async () => {
    const { owner, familyId } = await family();
    const joiner = await signUp('nope');
    await call('POST', `/invites/${await invite(owner.token, familyId)}`, { token: joiner.token });
    await call('DELETE', `/families/${familyId}/members/${joiner.user.id}`, { token: owner.token });
    expect((await call('GET', '/families', { token: joiner.token })).body.families).toEqual([]);
  });

  it('hides a family from non-members and rejects unknown invites', async () => {
    const { familyId } = await family();
    const stranger = await signUp('str');
    expect((await call('GET', `/families/${familyId}`, { token: stranger.token })).status).toBe(
      404,
    );
    expect((await call('GET', '/invites/NOPENOPE22')).status).toBe(404);
  });

  it('lets admins change roles and remove members, but not members', async () => {
    const { owner, familyId } = await family();
    const kid = await signUp('kid');
    const other = await signUp('oth');
    await joinFamily(owner.token, familyId, kid);
    await joinFamily(owner.token, familyId, other);

    const denied = await call('PATCH', `/families/${familyId}/members/${kid.user.id}`, {
      token: other.token,
      body: { role: 'admin' },
    });
    expect(denied.status).toBe(403);

    const child = await call('PATCH', `/families/${familyId}/members/${kid.user.id}`, {
      token: owner.token,
      body: { role: 'child' },
    });
    expect(child.status).toBe(200);

    const removed = await call('DELETE', `/families/${familyId}/members/${kid.user.id}`, {
      token: owner.token,
    });
    expect(removed.status).toBe(200);
    // Their session ended with their last family, so the phone drops to local mode.
    expect((await call('GET', `/families/${familyId}`, { token: kid.token })).status).toBe(401);

    const left = await call('DELETE', `/families/${familyId}/members/${other.user.id}`, {
      token: other.token,
    });
    expect(left.status).toBe(200);
  });

  it('refuses to hand the family to a child account', async () => {
    const { owner, familyId } = await family();
    const kid = await signUp('kiddo');
    await joinFamily(owner.token, familyId, kid);
    await call('PATCH', `/families/${familyId}/members/${kid.user.id}`, {
      token: owner.token,
      body: { role: 'child' },
    });
    const transfer = await call('PUT', `/families/${familyId}/owner`, {
      token: owner.token,
      body: { userId: kid.user.id },
    });
    expect(transfer.status).toBe(409);
  });

  it('keeps the owner until ownership is transferred', async () => {
    const { owner, familyId } = await family();
    const heir = await signUp('heir');
    await joinFamily(owner.token, familyId, heir);

    const leave = await call('DELETE', `/families/${familyId}/members/${owner.user.id}`, {
      token: owner.token,
    });
    expect(leave.status).toBe(409);

    const transfer = await call('PUT', `/families/${familyId}/owner`, {
      token: owner.token,
      body: { userId: heir.user.id },
    });
    expect(transfer.status).toBe(200);

    const detail = await call('GET', `/families/${familyId}`, { token: heir.token });
    expect(detail.body.role).toBe('admin');
    expect(detail.body.family.createdBy).toBe(heir.user.id);
    const gone = await call('DELETE', `/families/${familyId}/members/${owner.user.id}`, {
      token: owner.token,
    });
    expect(gone.status).toBe(200);
  });
});

describe('family device directory', () => {
  it('leaves out a device with no push token not seen for 30 days', async () => {
    const { owner, familyId } = await family();
    const mine = await registerDevice(owner.token);
    const member = await signUp('mem');
    const phone = await registerDevice(member.token);
    await joinFamily(owner.token, familyId, member);
    const list = async () =>
      (await call('GET', `/families/${familyId}/devices`, { token: owner.token })).body.devices
        .map((d: { id: string }) => d.id)
        .sort();
    expect(await list()).toEqual([mine.id, phone.id].sort());

    const old = new Date(Date.now() - DEVICE_STALE_MS - 60_000);
    await db.update(devices).set({ lastSeenAt: old }).where(eq(devices.id, phone.id));
    expect(await list()).toEqual([mine.id]);
    // A push token keeps it: the server can still wake it.
    await db.update(devices).set({ pushToken: 'fcm-old' }).where(eq(devices.id, phone.id));
    expect(await list()).toEqual([mine.id, phone.id].sort());
  });
});
