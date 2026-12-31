import { and, eq } from 'drizzle-orm';

import { db } from '../db/client';
import {
  expenseBudgets,
  expenseCategories,
  expenseRecurrences,
  expenseSettlements,
  expenses,
  type SyncEntity,
  wallets,
} from '../db/schema';
import { deleteBudget, setBudget } from './expense-budget.service';
import {
  type CategoryInput,
  createCategory,
  deleteCategory,
  updateCategory,
} from './expense-category.service';
import {
  createRecurrence,
  deleteRecurrence,
  type RecurrenceInput,
  updateRecurrence,
} from './expense-recurrence.service';
import { deleteSettlement, recordSettlement } from './expense-settlement.service';
import {
  authorizeExpenseEdit,
  createExpense,
  deleteExpense,
  type ExpenseInput,
  updateExpense,
  withShares,
} from './expense.service';
import { requireAdult } from './family-access.service';
import { type Handler, requireFields } from './sync-apply.service';
import { createWallet, updateWallet, type WalletInput } from './wallet.service';
import { status } from '../utils/http-error.util';

type FamilyTable =
  | typeof expenses
  | typeof expenseCategories
  | typeof expenseBudgets
  | typeof expenseRecurrences
  | typeof expenseSettlements
  | typeof wallets;

const inFamily = (table: FamilyTable) => async (familyId: string, id: string) => {
  const [row] = await db
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.id, id), eq(table.familyId, familyId)));
  return !!row;
};

const EXPENSE_FIELDS = ['description', 'amountCents', 'currency', 'paidBy', 'spentAt', 'split'];

/** The row as an input again, so a partial change can be laid over it and checked as a whole. */
async function asInput(expense: typeof expenses.$inferSelect): Promise<ExpenseInput> {
  const [row] = await withShares([expense]);
  return {
    ...row!,
    split: row!.shares.map(({ userId, amountCents }) => ({ userId, amountCents })),
  };
}

async function currentRecurrence(familyId: string, id: string): Promise<RecurrenceInput> {
  const [row] = await db
    .select()
    .from(expenseRecurrences)
    .where(and(eq(expenseRecurrences.id, id), eq(expenseRecurrences.familyId, familyId)));
  return {
    ...row!,
    rate: Number(row!.rate),
    split: row!.split as ExpenseInput['split'],
    spentAt: row!.nextDueAt.toISOString(),
    endsAt: row!.endsAt?.toISOString() ?? null,
  };
}

export const expenseHandlers = {
  expense: {
    exists: inFamily(expenses),
    create: async (a, id, fields) => {
      await requireAdult(a.familyId, a.userId);
      requireFields(fields, EXPENSE_FIELDS);
      return createExpense(a.familyId, a.userId, fields as ExpenseInput, id);
    },
    update: async (a, id, fields) => {
      const current = await asInput(await authorizeExpenseEdit(a.familyId, id, a.userId));
      return updateExpense(a.familyId, id, { ...current, ...fields });
    },
    delete: async (a, id) => {
      await authorizeExpenseEdit(a.familyId, id, a.userId);
      return deleteExpense(a.familyId, id);
    },
  },
  category: {
    exists: inFamily(expenseCategories),
    create: async (a, id, fields) => {
      await requireAdult(a.familyId, a.userId);
      requireFields(fields, ['name']);
      return createCategory(a.familyId, fields as CategoryInput & { name: string }, id);
    },
    update: async (a, id, fields) => {
      await requireAdult(a.familyId, a.userId);
      return updateCategory(a.familyId, id, fields);
    },
    delete: async (a, id) => {
      await requireAdult(a.familyId, a.userId);
      return deleteCategory(a.familyId, id);
    },
  },
  budget: {
    exists: inFamily(expenseBudgets),
    create: async (a, id, fields) => {
      await requireAdult(a.familyId, a.userId);
      requireFields(fields, ['limitCents']);
      return setBudget(a.familyId, fields as { limitCents: number }, id);
    },
    // A budget is its category and person; only the limit and rollover change.
    update: async (a, id, fields) => {
      await requireAdult(a.familyId, a.userId);
      const [row] = await db.select().from(expenseBudgets).where(eq(expenseBudgets.id, id));
      return setBudget(a.familyId, {
        ...row!,
        limitCents: Number(fields.limitCents ?? row!.limitCents),
        rollover: (fields.rollover as boolean | undefined) ?? row!.rollover,
      });
    },
    delete: async (a, id) => {
      await requireAdult(a.familyId, a.userId);
      return deleteBudget(a.familyId, id);
    },
  },
  recurrence: {
    exists: inFamily(expenseRecurrences),
    create: async (a, id, fields) => {
      await requireAdult(a.familyId, a.userId);
      requireFields(fields, [...EXPENSE_FIELDS, 'interval']);
      return createRecurrence(a.familyId, a.userId, fields as RecurrenceInput, id);
    },
    update: async (a, id, fields) => {
      await requireAdult(a.familyId, a.userId);
      const current = await currentRecurrence(a.familyId, id);
      return updateRecurrence(a.familyId, id, { ...current, ...fields });
    },
    delete: async (a, id) => {
      await requireAdult(a.familyId, a.userId);
      return deleteRecurrence(a.familyId, id);
    },
  },
  wallet: {
    exists: inFamily(wallets),
    create: async (a, id, fields) => {
      await requireAdult(a.familyId, a.userId);
      requireFields(fields, ['name']);
      return createWallet(a.familyId, a.userId, fields as WalletInput & { name: string }, id);
    },
    update: async (a, id, fields) => {
      await requireAdult(a.familyId, a.userId);
      return updateWallet(a.familyId, a.userId, id, fields);
    },
    // Entries keep pointing at a wallet, so it is archived rather than removed.
    delete: async () => {
      throw status(400, { error: 'Archive a wallet instead' });
    },
  },
  settlement: {
    exists: inFamily(expenseSettlements),
    create: async (a, id, fields) => {
      const member = await requireAdult(a.familyId, a.userId);
      requireFields(fields, ['fromUser', 'toUser', 'amountCents']);
      const input = fields as { fromUser: string; toUser: string; amountCents: number };
      return recordSettlement(a.familyId, a.userId, input, member.role === 'admin', id);
    },
    // A recorded payment is never edited, only removed.
    update: async () => {},
    delete: async (a, id) => {
      const member = await requireAdult(a.familyId, a.userId);
      return deleteSettlement(a.familyId, id, a.userId, member.role === 'admin');
    },
  },
} satisfies Partial<Record<SyncEntity, Handler>>;
