import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { db } from '../db/client';
import { familyInvites, lastSeen, sessions } from '../db/schema';
import { runPurge } from '../services/purge.service';
import { call, registerDevice, signUp } from './api.fixture';

const HOUR = 60 * 60_000;

describe('purge', () => {
  it('drops deviceless sessions, expired invites and old last-seen rows, and keeps the rest', async () => {
    const ana = await signUp('ana');
    await registerDevice(ana.token);
    const loose = await signUp('loose');
    const family = await call('POST', '/families', { token: ana.token, body: { name: 'F' } });
    await call('POST', `/families/${family.body.family.id}/invites`, { token: ana.token });
    await db.insert(lastSeen).values([
      { userId: ana.user.id, seenAt: new Date(Date.now() - 40 * 24 * HOUR) },
      { userId: loose.user.id, seenAt: new Date() },
    ]);

    await runPurge(Date.now() + 30 * 24 * HOUR);

    const left = await db.select({ userId: sessions.userId }).from(sessions);
    expect(left.map((row) => row.userId)).toContain(ana.user.id);
    expect(left.map((row) => row.userId)).not.toContain(loose.user.id);
    expect(await db.select().from(familyInvites)).toHaveLength(0);
    expect(await db.select().from(lastSeen).where(eq(lastSeen.userId, ana.user.id))).toHaveLength(
      0,
    );
  });
});
