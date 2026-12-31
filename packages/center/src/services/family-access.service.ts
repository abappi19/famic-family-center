import { and, eq, inArray, or } from 'drizzle-orm';

import { db } from '../db/client';
import { devices, familyMembers, type FamilyRole } from '../db/schema';
import { status } from '../utils/http-error.util';

/**
 * The one check every family-scoped route makes. A family you are not in answers 404, not 403, so
 * guessing ids does not reveal which families exist.
 */
export async function requireMember(
  familyId: string,
  userId: string,
  role?: FamilyRole,
  /** Only for a person withdrawing their own request: a pending row counts. */
  allowPending = false,
) {
  const [member] = await db
    .select()
    .from(familyMembers)
    .where(
      and(
        eq(familyMembers.familyId, familyId),
        eq(familyMembers.userId, userId),
        inArray(familyMembers.status, allowPending ? ['active', 'pending'] : ['active']),
      ),
    )
    .limit(1);

  // Pending members are not in yet: same answer as strangers.
  if (!member) throw status(404, { error: 'No such family' });
  if (role === 'admin' && member.role !== 'admin') {
    throw status(403, { error: 'Only a family admin can do that' });
  }
  return member;
}

/** A child can read the family's data and manage their own todos; anything that changes money is for adults. */
export async function requireAdult(familyId: string, userId: string) {
  const member = await requireMember(familyId, userId);
  if (member.role === 'child') throw status(403, { error: 'A child account cannot do that' });
  return member;
}

/** Users who share at least one family with `userId`, plus `userId` itself. */
export function familyPeersOf(userId: string) {
  const mine = db
    .select({ familyId: familyMembers.familyId })
    .from(familyMembers)
    .where(and(eq(familyMembers.userId, userId), eq(familyMembers.status, 'active')));
  return db
    .selectDistinct({ userId: familyMembers.userId })
    .from(familyMembers)
    .where(and(inArray(familyMembers.familyId, mine), eq(familyMembers.status, 'active')));
}

export async function requireSharedFamily(userId: string, otherUserId: string) {
  if (userId === otherUserId) return;
  const peers = await familyPeersOf(userId);
  // 404 for strangers, for the same reason as above.
  if (!peers.some((peer) => peer.userId === otherUserId))
    throw status(404, { error: 'No such user' });
}

/**
 * The ids of a family's active members. Every check that a person is "in the family" goes through
 * this, so a pending member can't be named on an expense, assigned a todo or budgeted for.
 */
export async function activeMemberIds(
  familyId: string,
  q: Pick<typeof db, 'select'> = db,
): Promise<string[]> {
  const rows = await q
    .select({ id: familyMembers.userId })
    .from(familyMembers)
    .where(and(eq(familyMembers.familyId, familyId), eq(familyMembers.status, 'active')));
  return rows.map((row) => row.id);
}

/** Refuses unless every device belongs to `userId` or to someone who shares a family with them. */
export async function requireFamilyDevices(userId: string, deviceIds: string[]) {
  // One round trip: the peers are a subquery, not a separate read.
  const allowed = await db
    .select({ id: devices.id })
    .from(devices)
    .where(
      and(
        inArray(devices.id, deviceIds),
        or(eq(devices.userId, userId), inArray(devices.userId, familyPeersOf(userId))),
      ),
    );
  if (allowed.length !== new Set(deviceIds).size) {
    throw status(403, { error: 'One of those devices is not in your family' });
  }
}
