import { and, eq } from 'drizzle-orm';

import { db } from '../db/client';
import { expenseBudgets, expenseCategories, expenseRecurrences, expenses } from '../db/schema';
import { familyWrite, tombstone } from './sync-stamp.service';
import { status } from '../utils/http-error.util';

const DEFAULTS = [
  { name: 'Groceries', emoji: '🛒' },
  { name: 'Bills', emoji: '💡' },
  { name: 'Eating out', emoji: '🍽️' },
  { name: 'Transport', emoji: '🚌' },
  { name: 'Health', emoji: '💊' },
  { name: 'Home', emoji: '🏠' },
  { name: 'Fun', emoji: '🎈' },
  { name: 'Other', emoji: '🧾' },
];

const INCOME_DEFAULTS = [
  { name: 'Salary', emoji: '💼' },
  { name: 'Business', emoji: '🏪' },
  { name: 'Gift', emoji: '🎁' },
  { name: 'Other income', emoji: '💰' },
].map((c) => ({ ...c, kind: 'in' as const }));

export type CategoryInput = {
  name?: string;
  emoji?: string;
  kind?: 'out' | 'in';
  color?: string | null;
  archived?: boolean;
  parentId?: string | null;
  sortOrder?: number;
};

/** The body as columns: `archived` becomes a time, and nothing else gets through. */
const columns = ({ name, emoji, kind, color, archived, parentId, sortOrder }: CategoryInput) => ({
  name,
  emoji,
  kind,
  color,
  parentId,
  sortOrder,
  archivedAt: archived === undefined ? undefined : archived ? new Date() : null,
});

/** A parent is another top-level category of the same family: groups are one level deep. */
async function checkParent(
  familyId: string,
  id: string | undefined,
  parentId: string | null | undefined,
) {
  if (!parentId) return;
  if (parentId === id) throw status(400, { error: 'A category cannot be its own group' });
  const [parent] = await db
    .select({ parentId: expenseCategories.parentId })
    .from(expenseCategories)
    .where(and(eq(expenseCategories.id, parentId), eq(expenseCategories.familyId, familyId)));
  if (!parent) throw status(400, { error: 'No such category' });
  if (parent.parentId) throw status(400, { error: 'Groups are one level deep' });
  if (id) {
    const [child] = await db
      .select({ id: expenseCategories.id })
      .from(expenseCategories)
      .where(eq(expenseCategories.parentId, id))
      .limit(1);
    if (child) throw status(400, { error: 'A group cannot go inside another group' });
  }
}

/**
 * A family's first visit creates the standard sets, so nobody starts from an empty picker. A
 * family from before income categories gets the income set on its next visit.
 */
export async function listCategories(familyId: string) {
  const rows = await db
    .select()
    .from(expenseCategories)
    .where(eq(expenseCategories.familyId, familyId));
  const missing = [
    ...(rows.length ? [] : DEFAULTS),
    ...(rows.some((c) => c.kind === 'in') ? [] : INCOME_DEFAULTS),
  ];
  if (!missing.length) return rows;
  const added = await familyWrite(familyId, (tx, version) =>
    tx
      .insert(expenseCategories)
      .values(missing.map((c) => ({ ...c, familyId, version })))
      .returning(),
  );
  return [...rows, ...added];
}

export async function createCategory(
  familyId: string,
  input: CategoryInput & { name: string },
  id?: string,
) {
  await checkParent(familyId, id, input.parentId);
  const [row] = await familyWrite(familyId, (tx, version) =>
    tx
      .insert(expenseCategories)
      .values({ ...columns(input), name: input.name, id, familyId, version })
      .returning(),
  );
  return row;
}

/**
 * The foreign keys would clear the category from expenses and rules and drop its budgets on their
 * own, with no change number or tombstone, so devices would never hear of it. Done here first.
 */
export async function deleteCategory(familyId: string, id: string) {
  await familyWrite(familyId, async (tx, version) => {
    const [category] = await tx
      .select({ id: expenseCategories.id })
      .from(expenseCategories)
      .where(and(eq(expenseCategories.id, id), eq(expenseCategories.familyId, familyId)));
    if (!category) throw status(404, { error: 'No such category' });
    await tx.update(expenses).set({ categoryId: null, version }).where(eq(expenses.categoryId, id));
    await tx
      .update(expenseCategories)
      .set({ parentId: null, version })
      .where(eq(expenseCategories.parentId, id));
    await tx
      .update(expenseRecurrences)
      .set({ categoryId: null, version })
      .where(eq(expenseRecurrences.categoryId, id));
    const budgets = await tx
      .delete(expenseBudgets)
      .where(eq(expenseBudgets.categoryId, id))
      .returning({ id: expenseBudgets.id });
    await tx.delete(expenseCategories).where(eq(expenseCategories.id, id));
    await tombstone(tx, familyId, version, 'category', [id]);
    await tombstone(
      tx,
      familyId,
      version,
      'budget',
      budgets.map((b) => b.id),
    );
  });
}

export async function updateCategory(familyId: string, id: string, input: CategoryInput) {
  await checkParent(familyId, id, input.parentId);
  const [row] = await familyWrite(familyId, (tx, version) =>
    tx
      .update(expenseCategories)
      .set({ ...columns(input), version })
      .where(and(eq(expenseCategories.id, id), eq(expenseCategories.familyId, familyId)))
      .returning(),
  );
  if (!row) throw status(404, { error: 'No such category' });
  return row;
}
