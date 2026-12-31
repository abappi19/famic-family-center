import { budgetSpent, budgetState, summarize } from '@famic/shared';
import { eq } from 'drizzle-orm';

import { db } from '../db/client';
import { expenseBudgets, expenses, families } from '../db/schema';
import type { Visibility } from './expense-visibility.service';
import { type ExpenseFilter, where, withShares } from './expense.service';
import { listSettlements } from './expense-settlement.service';

const inFamilyCurrency = (rows: Awaited<ReturnType<typeof withShares>>) =>
  rows.map((r) => ({
    ...r,
    spentAt: new Date(r.spentAt),
    amountCents: r.baseAmountCents,
    shares: r.shares.map((s) => ({ userId: s.userId, amountCents: s.baseAmountCents })),
  }));

/**
 * Totals for a date range, plus who owes whom over everything ever recorded: a balance that reset
 * with the month filter would hide a debt from the month before. Payments count only when the viewer
 * may see them, like the expenses, so a device works out the same balances from what it is sent.
 */
export async function expenseSummary(
  familyId: string,
  range: Pick<ExpenseFilter, 'from' | 'to'>,
  visibleTo: Visibility,
) {
  const [family] = await db
    .select({ currency: families.currency })
    .from(families)
    .where(eq(families.id, familyId));
  const inRange = summarize(
    inFamilyCurrency(
      await withShares(
        await db
          .select()
          .from(expenses)
          .where(where(familyId, { ...range, visibleTo })),
      ),
    ),
  );
  const everything = summarize(
    inFamilyCurrency(
      await withShares(await db.select().from(expenses).where(where(familyId, { visibleTo }))),
    ),
    (await listSettlements(familyId, visibleTo)).map((s) => ({
      from: s.fromUser,
      to: s.toUser,
      amountCents: s.amountCents,
    })),
  );

  return {
    currency: family!.currency,
    totalCents: inRange.totalCents,
    incomeCents: inRange.incomeCents,
    byCategory: inRange.byCategory,
    byMonth: inRange.byMonth,
    byMember: inRange.byMember,
    balances: everything.byMember.map(({ userId, balance }) => ({ userId, balance })),
    settlements: everything.settlements,
  };
}

export async function listBudgets(familyId: string, month: string, visibleTo: Visibility) {
  const start = new Date(`${month}-01T00:00:00Z`);
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);

  const [budgets, rows] = await Promise.all([
    db.select().from(expenseBudgets).where(eq(expenseBudgets.familyId, familyId)),
    db
      .select()
      .from(expenses)
      .where(where(familyId, { from: start.toISOString(), before: end.toISOString(), visibleTo })),
  ]);
  const monthExpenses = await withShares(rows);

  return budgets.map((b) => {
    const spentCents = budgetSpent(b, monthExpenses);
    return {
      ...b,
      createdAt: b.createdAt.toISOString(),
      spentCents,
      state: budgetState(spentCents, b.limitCents),
    };
  });
}
