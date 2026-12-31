import { and, eq, isNull, ne } from 'drizzle-orm';

import { db } from '../db/client';
import { devices, sessions, users } from '../db/schema';
import { status } from '../utils/http-error.util';
import { deleteDevices } from './device.service';
import { hashPassword, verifyPassword } from './password.service';

/**
 * How long a device must have been signed in before it may set a new password without the old
 * one. That is the only way back for someone who forgot it (there is no email), and the wait keeps
 * a session minted a moment ago, by a phished link say, from taking the account over.
 */
export const RECOVERY_AGE_MS = 24 * 60 * 60_000;

export async function changePassword(
  who: { userId: string; sessionId: string; deviceId: string | null },
  input: { current?: string; next: string; signOutOthers: boolean },
) {
  const { userId, sessionId, deviceId } = who;
  const [row] = await db.select().from(users).where(eq(users.id, userId));
  if (input.current !== undefined) {
    // 403, not 401: clients treat 401 as a dead session and sign out.
    if (!(await verifyPassword(input.current, row!.passwordHash)))
      throw status(403, { error: 'Wrong password' });
  } else {
    const [session] = await db
      .select({ createdAt: sessions.createdAt, platform: devices.platform })
      .from(sessions)
      .leftJoin(devices, eq(devices.id, sessions.deviceId))
      .where(eq(sessions.id, sessionId));
    // A browser is a companion the phone scanned in: it never resets the password on its own.
    if (
      !deviceId ||
      session!.platform === 'web' ||
      Date.now() - session!.createdAt.getTime() < RECOVERY_AGE_MS
    )
      throw status(403, { error: 'Enter your current password' });
  }

  await db
    .update(users)
    .set({ passwordHash: await hashPassword(input.next) })
    .where(eq(users.id, userId));

  if (input.signOutOthers) {
    // Other devices go with their sessions, envelopes and keys, as when signing out there.
    await deleteDevices(
      and(eq(devices.userId, userId), deviceId ? ne(devices.id, deviceId) : undefined),
    );
    await db
      .delete(sessions)
      .where(
        and(eq(sessions.userId, userId), ne(sessions.id, sessionId), isNull(sessions.deviceId)),
      );
  }
}
