import { defaultReciprocal, INVERSE_KIND } from '@famic/shared';
import { and, eq, inArray, isNull, notInArray, or, type SQLWrapper } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import { db } from '../db/client';
import { familyMembers, relationships, sharingPolicies, type RelationshipKind } from '../db/schema';
import { ageBandOf } from './birthdate.service';
import { familyPeersOf } from './family-access.service';
import { status } from '../utils/http-error.util';

export function listRelationships(familyId: string) {
  return db
    .select({
      userId: relationships.userId,
      otherId: relationships.otherId,
      kind: relationships.kind,
      label: relationships.label,
      accepted: relationships.accepted,
    })
    .from(relationships)
    .where(eq(relationships.familyId, familyId));
}

/**
 * `userId` is the `kind` of `otherId`; the reverse row is written with it. Nothing changes until
 * both people accept, except that the requester's own side is accepted by asking.
 */
export async function setRelationship(
  familyId: string,
  requesterId: string,
  input: { userId: string; otherId: string; kind: RelationshipKind; label?: string },
) {
  const { userId, otherId, kind } = input;
  const label = input.label?.trim() || null;
  if (userId === otherId) throw status(400, { error: 'Pick two different people' });
  const members = await db
    .select({ userId: familyMembers.userId })
    .from(familyMembers)
    .where(
      and(
        eq(familyMembers.familyId, familyId),
        eq(familyMembers.status, 'active'),
        inArray(familyMembers.userId, [userId, otherId]),
      ),
    );
  if (members.length !== 2) throw status(404, { error: 'No such member' });

  // A confirmed parent manages a child under 13, so their proposal is the child's answer too.
  const other = requesterId === userId ? otherId : requesterId === otherId ? userId : null;
  const forChild = !!other && (await managesChild(requesterId, other));
  const rows = [
    { familyId, userId, otherId, kind, label },
    { familyId, userId: otherId, otherId: userId, kind: INVERSE_KIND[kind], label: null },
  ].map((row) => ({
    ...row,
    accepted: row.userId === requesterId || (forChild && row.userId === other),
  }));
  await db.transaction(async (tx) => {
    for (const row of rows) {
      await tx
        .insert(relationships)
        .values(row)
        .onConflictDoUpdate({
          target: [relationships.familyId, relationships.userId, relationships.otherId],
          set: { kind: row.kind, label: row.label, accepted: row.accepted },
        });
    }
  });
}

const managesChild = async (parentId: string, childId: string) =>
  (await relationOf(parentId, childId)) === 'parent' && (await ageBandOf(childId)) === 'under13';

/**
 * `userId` accepts their side of the link with `otherId`, and says what `otherId` is to them
 * (`label`: Husband, Mom). An older app sends no label, so the server fills in the one the
 * proposer's word decides (Wife gives Husband), else none. The word is written only where none is
 * set yet, so the second person to accept an admin's proposal can't overwrite the first. A
 * confirmed parent may accept for a child under 13.
 */
export async function acceptRelationship(
  familyId: string,
  actorId: string,
  userId: string,
  otherId: string,
  label?: string,
) {
  if (actorId !== userId && !(await managesChild(actorId, userId))) {
    throw status(403, { error: 'Only they can accept this' });
  }
  await db.transaction(async (tx) => {
    const [row] = await tx
      .update(relationships)
      .set({ accepted: true })
      .where(
        and(
          eq(relationships.familyId, familyId),
          eq(relationships.userId, userId),
          eq(relationships.otherId, otherId),
        ),
      )
      .returning();
    if (!row) throw status(404, { error: 'Nothing to accept' });
    const reciprocal = label?.trim() || defaultReciprocal(row.label, row.kind);
    if (!reciprocal) return;
    await tx
      .update(relationships)
      .set({ label: reciprocal })
      .where(
        and(
          eq(relationships.familyId, familyId),
          eq(relationships.userId, otherId),
          eq(relationships.otherId, userId),
          isNull(relationships.label),
        ),
      );
  });
}

export async function removeRelationship(familyId: string, userId: string, otherId: string) {
  await db
    .delete(relationships)
    .where(
      and(
        eq(relationships.familyId, familyId),
        or(
          and(eq(relationships.userId, userId), eq(relationships.otherId, otherId)),
          and(eq(relationships.userId, otherId), eq(relationships.otherId, userId)),
        ),
      ),
    );
}

/**
 * Called after a member leaves or is removed: their links in that family go, and so do sharing
 * choices with people they no longer share any family with, so rejoining starts fresh.
 */
export async function forgetMember(familyId: string, userId: string) {
  await db
    .delete(relationships)
    .where(
      and(
        eq(relationships.familyId, familyId),
        or(eq(relationships.userId, userId), eq(relationships.otherId, userId)),
      ),
    );
  const peers = familyPeersOf(userId);
  await db
    .delete(sharingPolicies)
    .where(
      or(
        and(eq(sharingPolicies.sharerId, userId), notInArray(sharingPolicies.viewerId, peers)),
        and(eq(sharingPolicies.viewerId, userId), notInArray(sharingPolicies.sharerId, peers)),
      ),
    );
}

const activeFamiliesOf = (userId: string | SQLWrapper) =>
  db
    .select({ familyId: familyMembers.familyId })
    .from(familyMembers)
    .where(and(eq(familyMembers.userId, userId), eq(familyMembers.status, 'active')));

/** Strongest first, for two people related differently in two families. */
const PRIORITY: RelationshipKind[] = ['parent', 'spouse', 'child', 'sibling', 'other'];

/** Links both people accepted, in families both are still active in. */
function confirmedLinks(userId: string, otherId?: string) {
  const reverse = alias(relationships, 'reverse');
  return db
    .select({ kind: relationships.kind })
    .from(relationships)
    .innerJoin(
      reverse,
      and(
        eq(reverse.familyId, relationships.familyId),
        eq(reverse.userId, relationships.otherId),
        eq(reverse.otherId, relationships.userId),
      ),
    )
    .where(
      and(
        eq(relationships.userId, userId),
        otherId ? eq(relationships.otherId, otherId) : undefined,
        eq(relationships.accepted, true),
        eq(reverse.accepted, true),
        inArray(relationships.familyId, activeFamiliesOf(userId)),
        inArray(relationships.familyId, activeFamiliesOf(relationships.otherId)),
      ),
    );
}

/** What `userId` is to `otherId`. */
export async function relationOf(
  userId: string,
  otherId: string,
): Promise<RelationshipKind | null> {
  const rows = await confirmedLinks(userId, otherId);
  return PRIORITY.find((kind) => rows.some((row) => row.kind === kind)) ?? null;
}

export async function hasConfirmedParent(userId: string) {
  return (await confirmedLinks(userId)).some((row) => row.kind === 'child');
}
