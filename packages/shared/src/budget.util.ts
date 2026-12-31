import { type CategoryPart, categoryShares } from './parts.util';

export type BudgetExpense = {
  categoryId: string | null;
  baseAmountCents: number;
  shares: { userId: string; baseAmountCents: number }[];
  direction?: 'out' | 'in' | 'transfer';
  parts?: CategoryPart[] | null;
};

export type BudgetTarget = { categoryId: string | null; userId: string | null; limitCents: number };

/**
 * What a budget has used. A category budget counts the expenses in it (only its part of one split
 * across categories), a member budget counts that person's share, one with both counts that
 * person's share of that category, and one with neither (the overall budget) counts everything.
 * Only spending counts.
 */
export function budgetSpent(budget: BudgetTarget, expenses: BudgetExpense[]): number {
  let spent = 0;
  for (const e of expenses) {
    if (e.direction && e.direction !== 'out') continue;
    const inCategory = budget.categoryId
      ? (categoryShares(e).find((p) => p.categoryId === budget.categoryId)?.cents ?? 0)
      : e.baseAmountCents;
    if (!inCategory) continue;
    if (!budget.userId) {
      spent += inCategory;
      continue;
    }
    const share = e.shares.find((s) => s.userId === budget.userId)?.baseAmountCents ?? 0;
    // ponytail: a person's share of one category's part is prorated and rounded per entry.
    spent += e.baseAmountCents ? Math.round((share * inCategory) / e.baseAmountCents) : 0;
  }
  return spent;
}

/**
 * This month's limit with rollover: last month's unused part is added, or its overspend taken off.
 * Only one month back, so a long-unused budget doesn't pile up (ponytail: chain months if asked).
 */
export function rolledLimit(limitCents: number, lastMonthSpent: number): number {
  return limitCents + (limitCents - lastMonthSpent);
}

export type BudgetState = 'ok' | 'warning' | 'over';

/** A warning from 80% of the limit; over once it is passed. */
export function budgetState(spent: number, limit: number): BudgetState {
  return spent > limit ? 'over' : spent * 10 >= limit * 8 ? 'warning' : 'ok';
}
