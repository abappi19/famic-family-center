import { and, eq, gt } from 'drizzle-orm';

import { db } from '../../db/client';
import { families, ownerInvite } from '../../db/schema';
import { assertNoOtherFamily, createFamily, memberCount, requestToJoin } from '../family.service';
import { normaliseCode } from '../invite.service';
import { status } from '../../utils/http-error.util';

export async function findOwnerInvite(code: string) {
  const [row] = await db
    .select()
    .from(ownerInvite)
    .where(and(eq(ownerInvite.code, normaliseCode(code)), gt(ownerInvite.expiresAt, new Date())))
    .limit(1);
  return row ?? null;
}

const centerFamily = async () => (await db.select().from(families).limit(1))[0] ?? null;

/** What the join page shows for the reserved code, or null when `code` isn't it. */
export async function previewOwnerInvite(code: string) {
  const reserved = await findOwnerInvite(code);
  if (!reserved) return null;
  const family = await centerFamily();
  return {
    family: family
      ? { id: family.id, name: family.name, memberCount: await memberCount(family.id) }
      : { id: reserved.familyId, name: reserved.name, memberCount: 0 },
    expiresAt: reserved.expiresAt,
  };
}

const isUniqueViolation = (error: unknown) =>
  (error as { cause?: { code?: string } }).cause?.code === '23505';

/**
 * The reserved code: the first to redeem it creates the center's one family with the reserved id and
 * owns it. If the family exists by then, it joins like any invite (pending). Single use either way.
 * Null when `code` isn't the reserved one, so the caller goes on with a normal invite.
 */
export async function redeemOwnerInvite(code: string, userId: string) {
  const reserved = await findOwnerInvite(code);
  if (!reserved) return null;
  const existing = await centerFamily();
  await assertNoOtherFamily(userId, existing?.id);

  if (!existing) {
    try {
      const family = await createFamily(userId, { name: reserved.name, id: reserved.familyId });
      await db.delete(ownerInvite).where(eq(ownerInvite.code, reserved.code));
      return { familyId: family.id, status: 'active' as const };
    } catch (error) {
      // Someone redeemed it a moment earlier and the reserved id is taken: join theirs.
      if (!isUniqueViolation(error)) throw error;
    }
  }

  const familyId = existing?.id ?? reserved.familyId;
  const [spent] = await db
    .delete(ownerInvite)
    .where(eq(ownerInvite.code, reserved.code))
    .returning({ code: ownerInvite.code });
  if (!spent && existing) throw status(404, { error: 'This invite has expired or does not exist' });
  await requestToJoin(familyId, userId);
  return { familyId, status: 'pending' as const };
}
