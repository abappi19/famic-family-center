import { type CategoryPart, categoryShares } from './parts.util';
import type { Share } from './split.util';

export type SummaryExpense = {
  amountCents: number;
  categoryId: string | null;
  paidBy: string;
  spentAt: Date;
  shares: Share[];
  /** Spending when absent. */
  direction?: 'out' | 'in' | 'transfer';
  /** Split across categories, in the entry's own currency. */
  parts?: CategoryPart[] | null;
};

export type Settlement = { from: string; to: string; amountCents: number };

/**
 * Totals for a set of expenses.
 *
 * Amounts are in the family currency. Only spending counts in the totals and balances; income is
 * summed apart in `incomeCents`, and a transfer between members changes neither. `paid` is what a person put in, `owed` is their share of
 * everything. `balance` is paid minus owed, plus payments they made and minus payments they got:
 * positive means the family owes them. Months are UTC so the buckets do not shift with the server's
 * zone (ponytail: per-family time zone if a month edge ever matters).
 */
export function summarize(expenses: SummaryExpense[], payments: Settlement[] = []) {
  const byCategory = new Map<string | null, number>();
  const byMonth = new Map<string, number>();
  const members = new Map<string, { paid: number; owed: number; settled: number }>();
  const member = (id: string) => {
    let entry = members.get(id);
    if (!entry) members.set(id, (entry = { paid: 0, owed: 0, settled: 0 }));
    return entry;
  };

  let totalCents = 0;
  let incomeCents = 0;
  for (const e of expenses) {
    if (e.direction === 'in') incomeCents += e.amountCents;
    if (e.direction && e.direction !== 'out') continue;
    totalCents += e.amountCents;
    for (const part of categoryShares({ ...e, baseAmountCents: e.amountCents })) {
      byCategory.set(part.categoryId, (byCategory.get(part.categoryId) ?? 0) + part.cents);
    }
    const month = e.spentAt.toISOString().slice(0, 7);
    byMonth.set(month, (byMonth.get(month) ?? 0) + e.amountCents);
    member(e.paidBy).paid += e.amountCents;
    for (const s of e.shares) member(s.userId).owed += s.amountCents;
  }

  for (const p of payments) {
    member(p.from).settled += p.amountCents;
    member(p.to).settled -= p.amountCents;
  }

  const byMember = [...members].map(([userId, m]) => ({
    userId,
    paid: m.paid,
    owed: m.owed,
    balance: m.paid - m.owed + m.settled,
  }));

  return {
    totalCents,
    incomeCents,
    byCategory: [...byCategory]
      .map(([categoryId, amountCents]) => ({ categoryId, amountCents }))
      .sort((a, b) => b.amountCents - a.amountCents),
    byMonth: [...byMonth]
      .map(([month, amountCents]) => ({ month, amountCents }))
      .sort((a, b) => a.month.localeCompare(b.month)),
    byMember,
    settlements: settle(byMember),
  };
}

/** Who pays whom to clear every balance: the biggest debtor pays the biggest creditor until none is left. */
export function settle(balances: { userId: string; balance: number }[]): Settlement[] {
  const creditors = balances.filter((b) => b.balance > 0).map((b) => ({ ...b }));
  const debtors = balances
    .filter((b) => b.balance < 0)
    .map((b) => ({ userId: b.userId, balance: -b.balance }));
  const out: Settlement[] = [];

  while (creditors.length && debtors.length) {
    // In place: the loop reads and shifts these same arrays.
    creditors.sort((a, b) => b.balance - a.balance);
    debtors.sort((a, b) => b.balance - a.balance);
    const [c, d] = [creditors[0], debtors[0]];
    const amountCents = Math.min(c.balance, d.balance);
    out.push({ from: d.userId, to: c.userId, amountCents });
    c.balance -= amountCents;
    d.balance -= amountCents;
    if (c.balance === 0) creditors.shift();
    if (d.balance === 0) debtors.shift();
  }

  return out;
}
