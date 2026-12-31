import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { db } from '../db/client';
import { devices, sessions, users } from '../db/schema';
import { forgetCachedSessions } from '../services/session.service';
import { call, joinFamily, registerDevice, signUp } from './api.fixture';

async function family() {
  const owner = await signUp('own');
  const created = await call('POST', '/families', { token: owner.token, body: { name: 'F' } });
  return { owner, familyId: created.body.family.id as string };
}

const sessionsOf = async (userId: string) =>
  (await db.select().from(sessions).where(eq(sessions.userId, userId))).length;

describe('a removed member', () => {
  it('loses every session and device at once, even a cached read, but keeps the account', async () => {
    const { owner, familyId } = await family();
    const kid = await signUp('kid');
    const device = await registerDevice(kid.token);
    await joinFamily(owner.token, familyId, kid);
    // A read caches the session for 30 s.
    expect((await call('GET', `/families/${familyId}`, { token: kid.token })).status).toBe(200);

    await call('DELETE', `/families/${familyId}/members/${kid.user.id}`, { token: owner.token });

    expect((await call('GET', `/families/${familyId}`, { token: kid.token })).status).toBe(401);
    expect(await sessionsOf(kid.user.id)).toBe(0);
    expect(await db.select().from(devices).where(eq(devices.id, device.id))).toEqual([]);
    expect(await db.select().from(users).where(eq(users.id, kid.user.id))).toHaveLength(1);
  });

  it('ends the others’ sessions when the family is deleted, not the owner’s', async () => {
    const { owner, familyId } = await family();
    const kid = await signUp('kid');
    await joinFamily(owner.token, familyId, kid);
    expect((await call('DELETE', `/families/${familyId}`, { token: owner.token })).status).toBe(
      200,
    );
    expect((await call('GET', '/families', { token: kid.token })).status).toBe(401);
    expect((await call('GET', '/families', { token: owner.token })).status).toBe(200);
  });

  it('forgets cached copies of a person', async () => {
    const kid = await signUp('cache');
    expect((await call('GET', '/families', { token: kid.token })).status).toBe(200);
    await db.delete(sessions).where(eq(sessions.userId, kid.user.id));
    // Still read from this process's copy until it is dropped.
    expect((await call('GET', '/families', { token: kid.token })).status).toBe(200);
    forgetCachedSessions(kid.user.id);
    expect((await call('GET', '/families', { token: kid.token })).status).toBe(401);
  });
});
