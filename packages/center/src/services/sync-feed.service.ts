import { createHash } from 'node:crypto';

import { and, eq, gt, isNull, lte, or } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

import { db } from '../db/client';
import {
  expenseBudgets,
  expenseCategories,
  expenseRecurrences,
  expenseSettlements,
  expenses,
  families,
  type FamilyRole,
  type SyncEntity,
  syncTombstones,
  todoLists,
  todos,
  wallets,
} from '../db/schema';
import { listCategories } from './expense-category.service';
import { materializeRecurrences } from './expense-recurrence.service';
import { expenseVisibility } from './expense-visibility.service';
import { withShares } from './expense.service';
import { ensureWallet } from './wallet.service';

type Split = { userId: string }[];

/**
 * Everything in the family that changed after `cursor` and that this member may see.
 *
 * The upper bound is the family's counter read first: every write with a number up to it has
 * committed (`familyWrite` holds the family row until commit), so the next pull from there misses
 * nothing. A changed row the viewer may not see comes back as `gone`, so a device that had it while
 * it was visible drops it. `scope` names what the viewer may see; when it changed since the last
 * pull, visibility moved without any row changing, so the answer starts over from zero (`reset`).
 *
 * ponytail: no paging; a family's whole history is a few megabytes. Page by version range if one
 * outgrows that.
 */
export async function pullChanges(
  familyId: string,
  viewer: { id: string; role: FamilyRole },
  since: { cursor: number; scope?: string },
  withWallets = false,
) {
  await materializeRecurrences(familyId);
  await listCategories(familyId);
  if (withWallets) await ensureWallet(familyId);

  const visibility = await expenseVisibility(familyId, viewer.id);
  const scope = createHash('sha256')
    // An app's first pull with wallets starts over, so it gets the wallets made before it asked.
    .update(
      [viewer.role, ...visibility.sharerIds.toSorted(), ...(withWallets ? ['wallets'] : [])].join(
        ',',
      ),
    )
    .digest('base64url')
    .slice(0, 16);
  const reset = since.cursor > 0 && since.scope !== scope;
  const cursor = reset ? 0 : since.cursor;

  const [family] = await db
    .select({ version: families.version })
    .from(families)
    .where(eq(families.id, familyId));
  const upTo = family!.version;
  const changed = (version: AnyPgColumn) => and(gt(version, cursor), lte(version, upTo));

  const sees = (id: string) => id === viewer.id || visibility.sharerIds.includes(id);
  const gone: { entity: SyncEntity; id: string }[] = [];
  const keep = <R extends { id: string }>(
    entity: SyncEntity,
    rows: R[],
    visible: (r: R) => boolean,
  ) => {
    const shown: R[] = [];
    for (const row of rows) {
      if (visible(row)) shown.push(row);
      else gone.push({ entity, id: row.id });
    }
    return shown;
  };

  const listVisible = or(isNull(todoLists.ownerId), eq(todoLists.ownerId, viewer.id));
  const [
    expenseRows,
    settlements,
    categories,
    recurrences,
    budgets,
    lists,
    todoRows,
    tombstones,
    walletRows,
  ] = await Promise.all([
    db
      .select()
      .from(expenses)
      .where(and(eq(expenses.familyId, familyId), changed(expenses.version)))
      .then(withShares),
    db
      .select()
      .from(expenseSettlements)
      .where(and(eq(expenseSettlements.familyId, familyId), changed(expenseSettlements.version))),
    db
      .select()
      .from(expenseCategories)
      .where(and(eq(expenseCategories.familyId, familyId), changed(expenseCategories.version))),
    db
      .select()
      .from(expenseRecurrences)
      .where(and(eq(expenseRecurrences.familyId, familyId), changed(expenseRecurrences.version))),
    // Budgets are for adults only, the same as their route.
    viewer.role === 'child'
      ? []
      : db
          .select()
          .from(expenseBudgets)
          .where(and(eq(expenseBudgets.familyId, familyId), changed(expenseBudgets.version))),
    // Somebody else's personal list is never theirs to see, and a list's owner never changes,
    // so those rows are left out rather than sent as gone.
    db
      .select()
      .from(todoLists)
      .where(and(eq(todoLists.familyId, familyId), listVisible, changed(todoLists.version))),
    db
      .select({ todo: todos })
      .from(todos)
      .innerJoin(todoLists, eq(todoLists.id, todos.listId))
      .where(
        and(
          eq(todoLists.familyId, familyId),
          // A private money request reaches the one asked too.
          or(listVisible, eq(todos.assigneeId, viewer.id)),
          changed(todos.version),
        ),
      )
      .then((rows) => rows.map((r) => r.todo)),
    db
      .select({ entity: syncTombstones.entity, id: syncTombstones.rowId })
      .from(syncTombstones)
      .where(and(eq(syncTombstones.familyId, familyId), changed(syncTombstones.version))),
    // Somebody else's personal wallet is left out, as with personal lists.
    withWallets
      ? db
          .select()
          .from(wallets)
          .where(
            and(
              eq(wallets.familyId, familyId),
              or(isNull(wallets.ownerId), eq(wallets.ownerId, viewer.id)),
              changed(wallets.version),
            ),
          )
      : [],
  ]);

  // The same rules as the expense, payment and recurring lists.
  const changes = {
    expense: keep(
      'expense',
      expenseRows,
      (e) => sees(e.paidBy) || e.shares.some((s) => s.userId === viewer.id),
    ),
    settlement: keep(
      'settlement',
      settlements,
      (s) =>
        s.fromUser === viewer.id || s.toUser === viewer.id || (sees(s.fromUser) && sees(s.toUser)),
    ),
    recurrence: keep(
      'recurrence',
      recurrences,
      (r) =>
        visibility.sharerIds.includes(r.paidBy) ||
        (r.split as Split).some((s) => s.userId === viewer.id),
    ),
    category: categories,
    budget: budgets,
    todoList: lists,
    todo: todoRows,
    ...(withWallets && { wallet: walletRows }),
  } satisfies Partial<Record<SyncEntity, unknown[]>>;

  return {
    cursor: upTo,
    scope,
    reset,
    changes,
    gone: [...gone, ...tombstones.filter((t) => withWallets || t.entity !== 'wallet')],
  };
}
