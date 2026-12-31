import { eq } from 'drizzle-orm';

import { db } from '../db/client';
import { accessNotices, type AccessReason, devices, familyMembers, sessions } from '../db/schema';
import { deleteDevices } from './device.service';
import { forgetCachedSessions } from './session.service';

/** Remembers why somebody has no family here, for `GET /me` and the 401 of their ended sessions. */
export async function recordAccessNotice(
  userId: string,
  reason: AccessReason,
  familyId: string,
  tokenHashes: string[] = [],
) {
  const row = { reason, familyId, tokenHashes, createdAt: new Date() };
  await db
    .insert(accessNotices)
    .values({ userId, ...row })
    .onConflictDoUpdate({ target: accessNotices.userId, set: row });
}

/**
 * Ends a person's access to this center when they leave their family (removed, departed, or the
 * family deleted); a person is in one family per center. Their devices go with their sessions, so
 * their next request is a 401 whose code is the `reason`, and their open sockets hear `signed-out`
 * with the same reason at once (`closeDeviceSockets`); the phone drops to local mode. Their account
 * stays, so an invite can bring them back.
 */
export async function endCenterAccess(
  userId: string,
  reason: Exclude<AccessReason, 'rejected'>,
  familyId: string,
) {
  const tokens = await db
    .select({ hash: sessions.tokenHash })
    .from(sessions)
    .where(eq(sessions.userId, userId));
  await recordAccessNotice(
    userId,
    reason,
    familyId,
    tokens.map((t) => t.hash),
  );
  await deleteDevices(eq(devices.userId, userId), reason);
  // Sessions that never registered a device are in no device list.
  await db.delete(sessions).where(eq(sessions.userId, userId));
  forgetCachedSessions(userId);
}

/**
 * Where a person stands with a family here, for the app to show: a request waiting (`pending`), in
 * (`accepted`), refused (`rejected`), or out (`removed`, `left`, `family_deleted`); `none` before
 * any of it. The last four come from the notice, and only while they have no family.
 */
export async function membershipOf(userId: string) {
  const [member] = await db
    .select({ familyId: familyMembers.familyId, status: familyMembers.status })
    .from(familyMembers)
    .where(eq(familyMembers.userId, userId));
  if (member)
    return {
      status: member.status === 'pending' ? ('pending' as const) : ('accepted' as const),
      familyId: member.familyId,
      at: null,
    };
  const [notice] = await db.select().from(accessNotices).where(eq(accessNotices.userId, userId));
  return notice
    ? { status: notice.reason, familyId: notice.familyId, at: notice.createdAt }
    : { status: 'none' as const, familyId: null, at: null };
}
