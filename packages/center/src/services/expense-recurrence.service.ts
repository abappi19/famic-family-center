import { nextOccurrence } from '@famic/shared';
import { and, eq, isNull, lte, or, sql } from 'drizzle-orm';

import { db } from '../db/client';
import { expenseRecurrences, expenseShares, expenses, type RecurrenceInterval } from '../db/schema';
import type { Visibility } from './expense-visibility.service';
import { columns, type ExpenseInput, prepare } from './expense.service';
import { familyWrite, tombstone } from './sync-stamp.service';
import { status } from '../utils/http-error.util';

/** The most occurrences one read adds per rule; a long-idle rule catches up over a few reads. */
const CATCH_UP_LIMIT = 24;

const MAX_BACKDATE_MS = 366 * 24 * 3600 * 1000;

type Split = { userId: string; amountCents: number }[];

/** Same rule as the expense list: paid by someone who shares with the viewer, or the viewer has a share. */
export async function listRecurrences(familyId: string, v: Visibility) {
  const rows = await db
    .select()
    .from(expenseRecurrences)
    .where(eq(expenseRecurrences.familyId, familyId));
  return rows.filter(
    (r) =>
      v.sharerIds.includes(r.paidBy) || (r.split as Split).some((s) => s.userId === v.viewerId),
  );
}

export type RecurrenceInput = ExpenseInput & {
  interval: RecurrenceInterval;
  endsAt?: string | null;
  every?: number;
  confirm?: boolean;
};

/** The occurrence after `at`: `every` intervals on. */
export function nextDue(at: Date, interval: RecurrenceInterval, every: number) {
  let next = at;
  for (let i = 0; i < Math.max(1, every); i++) next = nextOccurrence(next, interval);
  return next;
}

async function recurrenceValues(familyId: string, input: RecurrenceInput) {
  if (new Date(input.spentAt).getTime() < Date.now() - MAX_BACKDATE_MS) {
    throw status(400, { error: 'A repeating expense cannot start more than a year ago' });
  }
  const p = await prepare(familyId, input);
  return {
    description: input.description,
    amountCents: input.amountCents,
    currency: p.currency,
    rate: String(p.rate),
    categoryId: input.categoryId ?? null,
    paidBy: input.paidBy,
    note: input.note ?? null,
    split: p.shares.map((s) => ({ userId: s.userId, amountCents: s.amountCents })),
    // Left out when absent, so an older app's edit keeps the stored direction.
    ...(input.direction && { direction: input.direction }),
    interval: input.interval,
    nextDueAt: new Date(input.spentAt),
    endsAt: input.endsAt ? new Date(input.endsAt) : null,
    ...(input.every !== undefined && { every: input.every }),
    ...(input.confirm !== undefined && { confirm: input.confirm }),
    ...(input.walletId !== undefined && { walletId: input.walletId }),
  };
}

export async function createRecurrence(
  familyId: string,
  userId: string,
  input: RecurrenceInput,
  id?: string,
) {
  const values = await recurrenceValues(familyId, input);
  const [row] = await familyWrite(familyId, (tx, version) =>
    tx
      .insert(expenseRecurrences)
      .values({ ...values, id, familyId, createdBy: userId, version })
      .returning(),
  );
  return row!;
}

/** Replaces a rule's terms. Occurrences already added stay as the expenses they became. */
export async function updateRecurrence(familyId: string, id: string, input: RecurrenceInput) {
  const values = await recurrenceValues(familyId, input);
  const [row] = await familyWrite(familyId, (tx, version) =>
    tx
      .update(expenseRecurrences)
      .set({ ...values, version })
      .where(and(eq(expenseRecurrences.id, id), eq(expenseRecurrences.familyId, familyId)))
      .returning(),
  );
  if (!row) throw status(404, { error: 'No such recurring expense' });
  return row;
}

export async function deleteRecurrence(familyId: string, id: string) {
  await familyWrite(familyId, async (tx, version) => {
    const gone = await tx
      .delete(expenseRecurrences)
      .where(and(eq(expenseRecurrences.id, id), eq(expenseRecurrences.familyId, familyId)))
      .returning({ id: expenseRecurrences.id });
    if (!gone.length) throw status(404, { error: 'No such recurring expense' });
    await tombstone(tx, familyId, version, 'recurrence', [id]);
  });
}

/**
 * Adds every occurrence that has come due since the last look, then moves each rule forward.
 *
 * Runs when a family's expenses are read rather than on a timer, so there is nothing to keep
 * running. Most reads find nothing due and take no lock. When something is, the family's write lock
 * makes two devices opening the app at once add each occurrence only once.
 */
export async function materializeRecurrences(familyId: string) {
  const now = new Date();
  // A bill to confirm is the app's to add, once somebody confirms it.
  const isDue = and(
    eq(expenseRecurrences.familyId, familyId),
    eq(expenseRecurrences.confirm, false),
    lte(expenseRecurrences.nextDueAt, now),
    or(
      isNull(expenseRecurrences.endsAt),
      sql`${expenseRecurrences.nextDueAt} <= ${expenseRecurrences.endsAt}`,
    ),
  );
  const [anyDue] = await db
    .select({ id: expenseRecurrences.id })
    .from(expenseRecurrences)
    .where(isDue)
    .limit(1);
  if (!anyDue) return;

  await familyWrite(familyId, async (tx, version) => {
    // Read again behind the lock: another request may have just added them.
    const due = await tx.select().from(expenseRecurrences).where(isDue);

    for (const rule of due) {
      let at = rule.nextDueAt;
      let added = 0;
      while (at <= now && (!rule.endsAt || at <= rule.endsAt) && added < CATCH_UP_LIMIT) {
        const input: ExpenseInput = {
          description: rule.description,
          amountCents: rule.amountCents,
          currency: rule.currency,
          rate: Number(rule.rate),
          categoryId: rule.categoryId,
          paidBy: rule.paidBy,
          spentAt: at.toISOString(),
          note: rule.note,
          split: rule.split as Split,
          direction: rule.direction,
          walletId: rule.walletId,
        };

        let p: Awaited<ReturnType<typeof prepare>>;
        try {
          p = await prepare(familyId, input, tx);
        } catch {
          // Somebody in the rule has left the family. A list must still load, so the rule ends here.
          await tx
            .update(expenseRecurrences)
            .set({ endsAt: now, version })
            .where(eq(expenseRecurrences.id, rule.id));
          break;
        }

        const [row] = await tx
          .insert(expenses)
          .values({
            ...columns(input, p),
            familyId,
            createdBy: rule.createdBy,
            recurrenceId: rule.id,
            version,
          })
          .returning({ id: expenses.id });
        await tx.insert(expenseShares).values(p.shares.map((s) => ({ ...s, expenseId: row!.id })));
        at = nextDue(at, rule.interval, rule.every);
        added++;
      }
      await tx
        .update(expenseRecurrences)
        .set({ nextDueAt: at, version })
        .where(eq(expenseRecurrences.id, rule.id));
    }
  });
}
