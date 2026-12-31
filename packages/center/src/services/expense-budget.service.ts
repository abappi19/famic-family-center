import { and, eq } from 'drizzle-orm';

import { db } from '../db/client';
import { expenseBudgets, expenseCategories } from '../db/schema';
import { activeMemberIds } from './family-access.service';
import { familyWrite, tombstone } from './sync-stamp.service';
import { status } from '../utils/http-error.util';

/**
 * One budget per category/member pair: setting it again changes the limit. Neither is the family's
 * overall budget.
 */
export async function setBudget(
  familyId: string,
  input: {
    categoryId?: string | null;
    userId?: string | null;
    limitCents: number;
    rollover?: boolean;
  },
  id?: string,
) {
  const categoryId = input.categoryId ?? null;
  const userId = input.userId ?? null;

  if (userId) {
    if (!(await activeMemberIds(familyId)).includes(userId))
      throw status(400, { error: 'That person is not in the family' });
  }
  if (categoryId) {
    const [c] = await db
      .select()
      .from(expenseCategories)
      .where(and(eq(expenseCategories.familyId, familyId), eq(expenseCategories.id, categoryId)));
    if (!c) throw status(400, { error: 'No such category' });
  }

  // Looked up inside the write, behind the family lock, so two devices can't both insert one.
  return familyWrite(familyId, async (tx, version) => {
    const existing = (
      await tx.select().from(expenseBudgets).where(eq(expenseBudgets.familyId, familyId))
    ).find((b) => b.categoryId === categoryId && b.userId === userId);
    if (existing) {
      const [row] = await tx
        .update(expenseBudgets)
        .set({ limitCents: input.limitCents, rollover: input.rollover, version })
        .where(eq(expenseBudgets.id, existing.id))
        .returning();
      return row!;
    }
    const [row] = await tx
      .insert(expenseBudgets)
      .values({
        id,
        familyId,
        categoryId,
        userId,
        limitCents: input.limitCents,
        rollover: input.rollover ?? false,
        version,
      })
      .returning();
    return row!;
  });
}

export async function deleteBudget(familyId: string, id: string) {
  await familyWrite(familyId, async (tx, version) => {
    const gone = await tx
      .delete(expenseBudgets)
      .where(and(eq(expenseBudgets.id, id), eq(expenseBudgets.familyId, familyId)))
      .returning({ id: expenseBudgets.id });
    if (!gone.length) throw status(404, { error: 'No such budget' });
    await tombstone(tx, familyId, version, 'budget', [id]);
  });
}
