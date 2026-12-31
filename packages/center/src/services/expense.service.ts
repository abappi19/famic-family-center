import { allocate, resolveSplit } from '@famic/shared';
import { and, desc, eq, gte, inArray, lt, lte, or, sql } from 'drizzle-orm';

import { db } from '../db/client';
import {
  type ExpenseDirection,
  type ExpensePart,
  expenseCategories,
  expenseShares,
  expenses,
  families,
  wallets,
} from '../db/schema';
import type { Visibility } from './expense-visibility.service';
import { activeMemberIds, requireAdult, requireMember } from './family-access.service';
import { familyWrite, tombstone } from './sync-stamp.service';
import { status } from '../utils/http-error.util';

export type ExpenseInput = {
  description: string;
  amountCents: number;
  categoryId?: string | null;
  currency: string;
  /** Family currency per one unit of `currency`; ignored (1) when it is the family's own. */
  rate?: number;
  paidBy: string;
  spentAt: string;
  note?: string | null;
  split: { userId: string; amountCents?: number }[];
  /** Spending when absent, so an older app's input stays an expense. */
  direction?: ExpenseDirection;
  /** Absent from an older app: the stored wallet stays. Null counts in the family's first wallet. */
  walletId?: string | null;
  /** A transfer's destination wallet. */
  toWalletId?: string | null;
  /** Absent from an older app: the stored labels stay. */
  labels?: string[];
  /** Split across categories; null puts it back in one. Absent keeps the stored split. */
  parts?: ExpensePart[] | null;
};

/** Labels as stored: trimmed, lower-case, no repeats, at most ten. */
export const cleanLabels = (labels: string[]) =>
  [...new Set(labels.map((l) => l.trim().toLowerCase()).filter(Boolean))].slice(0, 10);

export type ExpenseFilter = {
  from?: string;
  to?: string;
  categoryId?: string;
  paidBy?: string;
  /** Paid it or has a share in it. */
  memberId?: string;
  /** Hides what the viewer may not see; omitted for internal reads. */
  visibleTo?: Visibility;
  before?: string;
  limit?: number;
};

/** A database or a transaction on it, so a caller inside a transaction keeps its reads on that connection. */
export type Db = Pick<typeof db, 'select' | 'insert' | 'update' | 'delete'>;

async function assertMembers(familyId: string, userIds: string[], q: Db) {
  const ids = [...new Set(userIds)];
  const active = new Set(await activeMemberIds(familyId, q));
  if (!ids.every((id) => active.has(id)))
    throw status(400, { error: 'Everyone on an expense must be in the family' });
}

type ShareRow = { userId: string; amountCents: number; baseAmountCents: number };

function shape(row: typeof expenses.$inferSelect, shares: ShareRow[]) {
  return {
    ...row,
    rate: Number(row.rate),
    spentAt: row.spentAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    shares,
  };
}

export async function withShares(rows: (typeof expenses.$inferSelect)[]) {
  const shares = rows.length
    ? await db
        .select()
        .from(expenseShares)
        .where(
          inArray(
            expenseShares.expenseId,
            rows.map((r) => r.id),
          ),
        )
    : [];
  return rows.map((row) =>
    shape(
      row,
      shares
        .filter((s) => s.expenseId === row.id)
        .map(({ userId, amountCents, baseAmountCents }) => ({
          userId,
          amountCents,
          baseAmountCents,
        })),
    ),
  );
}

export function where(familyId: string, f: ExpenseFilter) {
  return and(
    eq(expenses.familyId, familyId),
    f.visibleTo
      ? or(
          inArray(expenses.paidBy, f.visibleTo.sharerIds),
          sql`exists (select 1 from ${expenseShares} where ${expenseShares.expenseId} = ${expenses.id} and ${expenseShares.userId} = ${f.visibleTo.viewerId})`,
        )
      : undefined,
    f.from ? gte(expenses.spentAt, new Date(f.from)) : undefined,
    f.to ? lte(expenses.spentAt, new Date(f.to)) : undefined,
    f.before ? lt(expenses.spentAt, new Date(f.before)) : undefined,
    f.categoryId ? eq(expenses.categoryId, f.categoryId) : undefined,
    f.paidBy ? eq(expenses.paidBy, f.paidBy) : undefined,
    f.memberId
      ? or(
          eq(expenses.paidBy, f.memberId),
          sql`exists (select 1 from ${expenseShares} where ${expenseShares.expenseId} = ${expenses.id} and ${expenseShares.userId} = ${f.memberId})`,
        )
      : undefined,
  );
}

export async function listExpenses(familyId: string, filter: ExpenseFilter) {
  const rows = await db
    .select()
    .from(expenses)
    .where(where(familyId, filter))
    .orderBy(desc(expenses.spentAt), desc(expenses.createdAt))
    .limit(Math.min(filter.limit ?? 100, 200));
  return withShares(rows);
}

export async function getExpense(familyId: string, id: string) {
  const [row] = await db
    .select()
    .from(expenses)
    .where(and(eq(expenses.id, id), eq(expenses.familyId, familyId)));
  if (!row) throw status(404, { error: 'No such expense' });
  return row;
}

/** Whoever added an expense, or a family admin, can change or remove it. */
export async function authorizeExpenseEdit(familyId: string, expenseId: string, userId: string) {
  await requireAdult(familyId, userId);
  const expense = await getExpense(familyId, expenseId);
  if (expense.createdBy !== userId) await requireMember(familyId, userId, 'admin');
  return expense;
}

/** Validates an input and works out the stored rows: family-currency amount at the locked rate, and both sets of shares. */
export async function prepare(familyId: string, input: ExpenseInput, q: Db = db) {
  const resolved = resolveSplit(input.amountCents, input.split);
  if ('error' in resolved) throw status(400, { error: resolved.error });
  // To one other person, or to the payer's own other wallet ("Move money").
  if (
    input.direction === 'transfer' &&
    (resolved.shares.length !== 1 ||
      (resolved.shares[0]!.userId === input.paidBy &&
        (!input.toWalletId || input.toWalletId === input.walletId)))
  )
    throw status(400, {
      error: 'A transfer goes from the payer to one other person, or to another wallet',
    });
  await assertMembers(familyId, [input.paidBy, ...resolved.shares.map((s) => s.userId)], q);

  if (input.parts) {
    const sum = input.parts.reduce((t, p) => t + p.amountCents, 0);
    const distinct = new Set(input.parts.map((p) => p.categoryId)).size;
    if (input.parts.length < 2 || distinct !== input.parts.length || sum !== input.amountCents)
      throw status(400, {
        error: 'Give two or more different categories whose parts add up to the amount',
      });
  }
  const categoryIds = [input.categoryId, ...(input.parts ?? []).map((p) => p.categoryId)];
  for (const categoryId of new Set(categoryIds)) {
    if (!categoryId) continue;
    const [category] = await q
      .select({ id: expenseCategories.id })
      .from(expenseCategories)
      .where(and(eq(expenseCategories.id, categoryId), eq(expenseCategories.familyId, familyId)));
    if (!category) throw status(400, { error: 'No such category' });
  }

  for (const walletId of [input.walletId, input.toWalletId]) {
    if (!walletId) continue;
    const [wallet] = await q
      .select({ id: wallets.id })
      .from(wallets)
      .where(and(eq(wallets.id, walletId), eq(wallets.familyId, familyId)));
    if (!wallet) throw status(400, { error: 'No such wallet' });
  }

  const [family] = await q
    .select({ currency: families.currency })
    .from(families)
    .where(eq(families.id, familyId));
  const currency = input.currency.toUpperCase();
  const rate = currency === family!.currency ? 1 : input.rate;
  if (!rate || rate <= 0)
    throw status(400, { error: `Give the rate from ${currency} to ${family!.currency}` });

  const baseAmountCents = Math.round(input.amountCents * rate);
  const base = new Map(
    allocate(baseAmountCents, resolved.shares).map((s) => [s.userId, s.amountCents]),
  );
  const shares = resolved.shares.map((s) => ({ ...s, baseAmountCents: base.get(s.userId)! }));
  return { currency, rate, baseAmountCents, shares };
}

type Prepared = Awaited<ReturnType<typeof prepare>>;

export const columns = (input: ExpenseInput, p: Prepared) => ({
  description: input.description,
  amountCents: input.amountCents,
  currency: p.currency,
  rate: String(p.rate),
  baseAmountCents: p.baseAmountCents,
  // A split entry is filed under its biggest part, which is what an older app shows.
  categoryId: input.parts
    ? input.parts.reduce((a, b) => (b.amountCents > a.amountCents ? b : a)).categoryId
    : (input.categoryId ?? null),
  paidBy: input.paidBy,
  spentAt: new Date(input.spentAt),
  note: input.note ?? null,
  // Left out when absent, so an older app's edit keeps the stored direction.
  ...(input.direction && { direction: input.direction }),
  ...(input.walletId !== undefined && { walletId: input.walletId }),
  ...(input.toWalletId !== undefined && {
    toWalletId: input.direction === 'transfer' ? input.toWalletId : null,
  }),
  ...(input.labels !== undefined && { labels: cleanLabels(input.labels) }),
  ...(input.parts !== undefined && { parts: input.parts }),
});

/** `id` is a device's own id for an expense made offline; the server makes one otherwise. */
export async function createExpense(
  familyId: string,
  userId: string,
  input: ExpenseInput,
  id?: string,
) {
  const p = await prepare(familyId, input);
  return familyWrite(familyId, async (tx, version) => {
    const [row] = await tx
      .insert(expenses)
      .values({ ...columns(input, p), id, familyId, createdBy: userId, version })
      .returning();
    await tx.insert(expenseShares).values(p.shares.map((s) => ({ ...s, expenseId: row!.id })));
    return shape(row!, p.shares);
  });
}

export async function updateExpense(familyId: string, id: string, input: ExpenseInput) {
  await getExpense(familyId, id);
  const p = await prepare(familyId, input);
  return familyWrite(familyId, async (tx, version) => {
    const [row] = await tx
      .update(expenses)
      .set({ ...columns(input, p), updatedAt: new Date(), version })
      .where(eq(expenses.id, id))
      .returning();
    await tx.delete(expenseShares).where(eq(expenseShares.expenseId, id));
    await tx.insert(expenseShares).values(p.shares.map((s) => ({ ...s, expenseId: id })));
    return shape(row!, p.shares);
  });
}

export async function deleteExpense(familyId: string, id: string) {
  await familyWrite(familyId, async (tx, version) => {
    await tx.delete(expenses).where(and(eq(expenses.id, id), eq(expenses.familyId, familyId)));
    await tombstone(tx, familyId, version, 'expense', [id]);
  });
}
