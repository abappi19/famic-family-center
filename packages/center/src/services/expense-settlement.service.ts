import { and, eq } from 'drizzle-orm';

import { db } from '../db/client';
import { expenseSettlements } from '../db/schema';
import type { Visibility } from './expense-visibility.service';
import { activeMemberIds } from './family-access.service';
import { familyWrite, tombstone } from './sync-stamp.service';
import { status } from '../utils/http-error.util';

export function allSettlements(familyId: string) {
  return db.select().from(expenseSettlements).where(eq(expenseSettlements.familyId, familyId));
}

/** A payment shows to its two people, and to a viewer who may see both people's expenses. */
export async function listSettlements(familyId: string, v: Visibility) {
  const rows = await allSettlements(familyId);
  const sees = (id: string) => id === v.viewerId || v.sharerIds.includes(id);
  return rows.filter(
    (r) =>
      r.fromUser === v.viewerId || r.toUser === v.viewerId || (sees(r.fromUser) && sees(r.toUser)),
  );
}

/** A payment between two members, in the family currency. It moves their balances, not any category total. */
export async function recordSettlement(
  familyId: string,
  userId: string,
  input: { fromUser: string; toUser: string; amountCents: number },
  isAdmin: boolean,
  id?: string,
) {
  if (!isAdmin && ![input.fromUser, input.toUser].includes(userId))
    throw status(403, { error: 'Only the payer, the payee or an admin can record a payment' });
  if (input.fromUser === input.toUser) throw status(400, { error: 'Pick two different people' });
  const ids = new Set(await activeMemberIds(familyId));
  if (!ids.has(input.fromUser) || !ids.has(input.toUser))
    throw status(400, { error: 'Both people must be in the family' });

  const [row] = await familyWrite(familyId, (tx, version) =>
    tx
      .insert(expenseSettlements)
      .values({ ...input, id, familyId, createdBy: userId, version })
      .returning(),
  );
  return row!;
}

export async function deleteSettlement(
  familyId: string,
  id: string,
  userId: string,
  isAdmin: boolean,
) {
  const [row] = await db
    .select()
    .from(expenseSettlements)
    .where(and(eq(expenseSettlements.id, id), eq(expenseSettlements.familyId, familyId)));
  if (!row) throw status(404, { error: 'No such payment' });
  if (row.createdBy !== userId && !isAdmin)
    throw status(403, { error: 'Only who recorded it or an admin can remove it' });
  await familyWrite(familyId, async (tx, version) => {
    await tx.delete(expenseSettlements).where(eq(expenseSettlements.id, id));
    await tombstone(tx, familyId, version, 'settlement', [id]);
  });
}
