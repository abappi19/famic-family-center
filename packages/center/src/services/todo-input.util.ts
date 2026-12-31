import type { TodoRepeat } from '@famic/shared';
import { and, eq } from 'drizzle-orm';

import { db } from '../db/client';
import { expenses, type TodoKind, type TodoStep } from '../db/schema';
import { activeMemberIds } from './family-access.service';
import { status } from '../utils/http-error.util';

export type TodoInput = {
  title: string;
  note?: string | null;
  assigneeId?: string | null;
  dueAt?: string | null;
  remindAt?: string | null;
  done?: boolean;
  repeat?: TodoRepeat | null;
  kind?: TodoKind | null;
  amountCents?: number | null;
  expenseId?: string | null;
  declined?: boolean;
  important?: boolean;
  myDay?: string | null;
  steps?: TodoStep[] | null;
  position?: number | null;
  started?: boolean;
  /** On an edit, the list to move it to. */
  listId?: string;
};

export async function assertAssignee(
  familyId: string,
  assigneeId: string | null | undefined,
  list: { ownerId: string | null },
  kind: TodoKind | null | undefined,
) {
  if (!assigneeId) return;
  // Only its owner can see a personal list, so handing a task to anyone else sends it nowhere. A
  // request asked in a chat is the exception: it stays between the two people, so the one asked
  // sees it too.
  if (list.ownerId && assigneeId !== list.ownerId && !kind)
    throw status(400, { error: 'A personal list can only have its owner as assignee' });
  if (!(await activeMemberIds(familyId)).includes(assigneeId))
    throw status(400, { error: 'The assignee must be in the family' });
}

export const columns = (input: Partial<TodoInput>, userId: string) => ({
  ...(input.title !== undefined && { title: input.title }),
  ...(input.note !== undefined && { note: input.note }),
  ...(input.assigneeId !== undefined && { assigneeId: input.assigneeId }),
  ...(input.dueAt !== undefined && { dueAt: input.dueAt ? new Date(input.dueAt) : null }),
  ...(input.remindAt !== undefined && {
    remindAt: input.remindAt ? new Date(input.remindAt) : null,
  }),
  ...(input.repeat !== undefined && { repeat: input.repeat }),
  ...(input.kind !== undefined && { kind: input.kind }),
  ...(input.amountCents !== undefined && { amountCents: input.amountCents }),
  ...(input.expenseId !== undefined && { expenseId: input.expenseId }),
  ...(input.important !== undefined && { important: input.important }),
  ...(input.myDay !== undefined && { myDayOn: input.myDay, myDayBy: input.myDay ? userId : null }),
  ...(input.steps !== undefined && { steps: input.steps }),
  ...(input.position !== undefined && { position: input.position }),
  ...(input.started !== undefined && { startedAt: input.started ? new Date() : null }),
});

export async function assertExpense(familyId: string, expenseId: string | null | undefined) {
  if (!expenseId) return;
  const [row] = await db
    .select({ id: expenses.id })
    .from(expenses)
    .where(and(eq(expenses.id, expenseId), eq(expenses.familyId, familyId)));
  if (!row) throw status(400, { error: 'No such expense' });
}
