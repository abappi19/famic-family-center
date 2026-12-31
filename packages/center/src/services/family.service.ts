import { and, asc, count, eq, gt } from 'drizzle-orm';

import { db } from '../db/client';
import {
  families,
  familyMembers,
  ownerInvite,
  users,
  type Family,
  type FamilyRole,
  type MemberStatus,
} from '../db/schema';
import { ageBandOf, hasChildRole } from './birthdate.service';
import { followFamilyName, loadSettings } from './center-settings.service';
import { assertFamilyHasRoom } from './family-capacity.service';
import { requireMember } from './family-access.service';
import { endCenterAccess } from './member-access.service';
import { forgetMember } from './relationship.service';
import { status } from '../utils/http-error.util';

/** One family per person (the unique index backs this up); asking again for the same one is fine. */
export async function assertNoOtherFamily(userId: string, familyId?: string) {
  const [row] = await db
    .select({ familyId: familyMembers.familyId })
    .from(familyMembers)
    .where(eq(familyMembers.userId, userId));
  if (row && row.familyId !== familyId)
    throw status(409, { error: 'You’re already in a family. Leave it first.' });
}

/** The center's own family: the first one made (from the owner invite). Center admin counts only here. */
export async function centerFamily() {
  const [family] = await db.select().from(families).orderBy(asc(families.createdAt)).limit(1);
  return family ?? null;
}

/**
 * `POST /families` under the owner's settings: `createFamily: operator` leaves families to the admin
 * API, `families: single` stops a second one, and while the owner invite waits, it alone makes the
 * first. The owner invite's own redemption calls `createFamily` directly and skips this.
 */
export async function assertMayCreateFamily() {
  const settings = await loadSettings();
  if (settings.createFamily === 'operator')
    throw status(403, { error: 'Only the center’s owner can add a family here' });
  if (await centerFamily()) {
    if (settings.families === 'single')
      throw status(403, { error: 'This center holds one family. Ask for an invite to join it.' });
    return;
  }
  const [reserved] = await db
    .select({ code: ownerInvite.code })
    .from(ownerInvite)
    .where(gt(ownerInvite.expiresAt, new Date()))
    .limit(1);
  if (reserved) throw status(403, { error: 'This center’s family is made from its owner invite' });
}

/** Not by a child account: the creator owns the family, and a child can't own one. */
export async function createFamily(
  userId: string,
  input: { name: string; currency?: string; id?: string },
) {
  if ((await hasChildRole(userId)) || (await ageBandOf(userId)) === 'under13')
    throw status(403, { error: 'A child account can’t create a family' });
  await assertNoOtherFamily(userId);
  return db
    .transaction(async (tx) => {
      const [family] = await tx
        .insert(families)
        .values({
          id: input.id,
          name: input.name.trim(),
          currency: input.currency?.toUpperCase(),
          createdBy: userId,
        })
        .returning();
      await tx.insert(familyMembers).values({ familyId: family!.id, userId, role: 'admin' });
      return family!;
    })
    .then(async (family) => {
      await followFamilyName(family.name);
      return family;
    });
}

export async function listMyFamilies(userId: string) {
  return db
    .select({ family: families, role: familyMembers.role, status: familyMembers.status })
    .from(familyMembers)
    .innerJoin(families, eq(families.id, familyMembers.familyId))
    .where(eq(familyMembers.userId, userId))
    .orderBy(familyMembers.joinedAt);
}

export async function listMembers(familyId: string, memberStatus: MemberStatus = 'active') {
  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      fullName: users.fullName,
      avatar: users.avatar,
      avatarHash: users.avatarHash,
      role: familyMembers.role,
      joinedAt: familyMembers.joinedAt,
      phone: users.phone,
      phoneVerifiedAt: users.phoneVerifiedAt,
      availability: users.availability,
    })
    .from(familyMembers)
    .innerJoin(users, eq(users.id, familyMembers.userId))
    .where(and(eq(familyMembers.familyId, familyId), eq(familyMembers.status, memberStatus)));
  // Somebody waiting to be let in is not family yet: the admin sees the badge, not the number.
  return memberStatus === 'active' ? rows : rows.map((row) => ({ ...row, phone: null }));
}

export async function getFamily(familyId: string) {
  const [family] = await db.select().from(families).where(eq(families.id, familyId)).limit(1);
  if (!family) throw status(404, { error: 'No such family' });
  return family;
}

/** Waits for an admin; `approveMember` lets them in. */
export async function requestToJoin(familyId: string, userId: string) {
  await assertNoOtherFamily(userId, familyId);
  await db
    .insert(familyMembers)
    .values({ familyId, userId, role: 'member', status: 'pending' })
    .onConflictDoNothing();
}

/** From an invite locked to the person's email: the admin already picked them, so no approval. */
export async function joinActive(familyId: string, userId: string) {
  await assertNoOtherFamily(userId, familyId);
  await assertFamilyHasRoom(familyId);
  await db
    .insert(familyMembers)
    .values({ familyId, userId, role: 'member', status: 'active' })
    .onConflictDoUpdate({
      target: [familyMembers.familyId, familyMembers.userId],
      set: { status: 'active', joinedAt: new Date() },
    });
}

export async function approveMember(familyId: string, userId: string) {
  await assertFamilyHasRoom(familyId);
  const updated = await db
    .update(familyMembers)
    .set({ status: 'active', joinedAt: new Date() })
    .where(
      and(
        eq(familyMembers.familyId, familyId),
        eq(familyMembers.userId, userId),
        eq(familyMembers.status, 'pending'),
      ),
    )
    .returning();
  if (!updated.length) throw status(404, { error: 'Nobody is waiting with that id' });
}

/**
 * Admins move people between member and child. Only the owner (`families.created_by`) grants or
 * revokes admin, and the owner can't be demoted or removed: they hand ownership over first.
 */
export async function setRole(familyId: string, userId: string, role: FamilyRole, actorId: string) {
  const family = await getFamily(familyId);
  const [current] = await db
    .select({ role: familyMembers.role })
    .from(familyMembers)
    .where(and(eq(familyMembers.familyId, familyId), eq(familyMembers.userId, userId)))
    .limit(1);
  if (!current) throw status(404, { error: 'No such member' });
  if ((current.role === 'admin') !== (role === 'admin') && family.createdBy !== actorId) {
    throw status(403, { error: 'Only the owner can grant or revoke admin' });
  }
  if (family.createdBy === userId && role !== 'admin') {
    throw status(409, { error: 'Transfer ownership before changing the owner’s role' });
  }
  const updated = await db
    .update(familyMembers)
    .set({ role })
    .where(and(eq(familyMembers.familyId, familyId), eq(familyMembers.userId, userId)))
    .returning();
  if (!updated.length) throw status(404, { error: 'No such member' });
}

export async function removeMember(familyId: string, userId: string) {
  const family = await getFamily(familyId);
  if (family.createdBy === userId) {
    throw status(409, { error: 'Transfer ownership before leaving the family' });
  }
  const [removed] = await db
    .delete(familyMembers)
    .where(and(eq(familyMembers.familyId, familyId), eq(familyMembers.userId, userId)))
    .returning({ status: familyMembers.status });
  await forgetMember(familyId, userId);
  return removed?.status;
}

/** Only to an active adult member: a child account can't own a family. */
export async function transferOwnership(familyId: string, toUserId: string) {
  await db.transaction(async (tx) => {
    const [target] = await tx
      .select({ role: familyMembers.role })
      .from(familyMembers)
      .where(
        and(
          eq(familyMembers.familyId, familyId),
          eq(familyMembers.userId, toUserId),
          eq(familyMembers.status, 'active'),
        ),
      );
    if (!target) throw status(404, { error: 'No such member' });
    if (target.role === 'child')
      throw status(409, { error: 'A child account can’t own the family' });
    const updated = await tx
      .update(familyMembers)
      .set({ role: 'admin' })
      .where(
        and(
          eq(familyMembers.familyId, familyId),
          eq(familyMembers.userId, toUserId),
          eq(familyMembers.status, 'active'),
        ),
      )
      .returning();
    if (!updated.length) throw status(404, { error: 'No such member' });
    await tx.update(families).set({ createdBy: toUserId }).where(eq(families.id, familyId));
  });
}

export async function memberCount(familyId: string) {
  const [row] = await db
    .select({ count: count() })
    .from(familyMembers)
    .where(and(eq(familyMembers.familyId, familyId), eq(familyMembers.status, 'active')));
  return row?.count ?? 0;
}

export type FamilyFields = Partial<Pick<Family, 'name' | 'currency' | 'mediaRules'>>;

/** Admins only. `mediaRules` replaces the whole set. */
export async function updateFamily(familyId: string, userId: string, fields: FamilyFields) {
  await requireMember(familyId, userId, 'admin');
  const before = fields.name ? (await getFamily(familyId)).name : undefined;
  const [family] = await db
    .update(families)
    .set({ ...fields, currency: fields.currency?.toUpperCase() })
    .where(eq(families.id, familyId))
    .returning();
  if (fields.name && family) await followFamilyName(family.name, before);
  return family;
}

export async function deleteFamily(familyId: string, userId: string) {
  await requireMember(familyId, userId);
  const family = await getFamily(familyId);
  if (family.createdBy !== userId) {
    throw status(403, { error: 'Only the owner can delete the family' });
  }
  const members = await db
    .select({ userId: familyMembers.userId })
    .from(familyMembers)
    .where(eq(familyMembers.familyId, familyId));
  await db.delete(families).where(eq(families.id, familyId));
  // The others have no family left here: their phones drop to local mode.
  for (const { userId: member } of members) if (member !== userId) await endCenterAccess(member);
}
