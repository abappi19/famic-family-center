import { nextRepeat } from '@famic/shared';
import { and, asc, eq, isNotNull, isNull, or, sql } from 'drizzle-orm';

import { db } from '../db/client';
import { type FamilyRole, todoLists, todos } from '../db/schema';
import { getList } from './todo-list.service';
import { assertAssignee, assertExpense, columns, type TodoInput } from './todo-input.util';
import { familyWrite, tombstone, type Tx } from './sync-stamp.service';

export {
  createTodoList,
  deleteTodoList,
  listTodoLists,
  updateTodoList,
  type TodoListLook,
} from './todo-list.service';
import { status } from '../utils/http-error.util';
export type { TodoInput } from './todo-input.util';

export type TodoFilter = { listId?: string; assigneeId?: string; done?: boolean };

export async function listTodos(familyId: string, userId: string, filter: TodoFilter) {
  return db
    .select({ todo: todos })
    .from(todos)
    .innerJoin(todoLists, eq(todoLists.id, todos.listId))
    .where(
      and(
        eq(todoLists.familyId, familyId),
        or(
          or(isNull(todoLists.ownerId), eq(todoLists.ownerId, userId)),
          // A private money request shows to the one asked too.
          eq(todos.assigneeId, userId),
        ),
        filter.listId ? eq(todos.listId, filter.listId) : undefined,
        filter.assigneeId ? eq(todos.assigneeId, filter.assigneeId) : undefined,
        filter.done === undefined
          ? undefined
          : filter.done
            ? isNotNull(todos.doneAt)
            : isNull(todos.doneAt),
      ),
    )
    .orderBy(sql`${todos.doneAt} asc nulls first`, asc(todos.dueAt), asc(todos.createdAt))
    .then((rows) => rows.map((r) => r.todo));
}

export async function createTodo(
  familyId: string,
  userId: string,
  listId: string,
  input: TodoInput,
  id?: string,
) {
  const list = await getList(familyId, userId, listId);
  await assertAssignee(familyId, input.assigneeId, list, input.kind);
  await assertExpense(familyId, input.expenseId);
  const [row] = await familyWrite(familyId, (tx, version) =>
    tx
      .insert(todos)
      .values({
        ...columns(input, userId),
        id,
        title: input.title,
        listId,
        createdBy: userId,
        assignedAt: input.assigneeId ? new Date() : null,
        version,
      })
      .returning(),
  );
  return row;
}

export async function updateTodo(
  familyId: string,
  userId: string,
  todoId: string,
  input: Partial<TodoInput>,
  role: FamilyRole = 'member',
  // A device that ticks a repeating todo offline makes the next copy itself, so it shows at once.
  { makeNextCopy = true } = {},
) {
  const { row: existing, list: from } = await getTodo(familyId, userId, todoId, role);
  let list = from;
  if (input.listId && input.listId !== existing.listId) {
    // Somebody else's private request stays in their list.
    if (from.ownerId && from.ownerId !== userId) throw status(403, { error: 'Not your list' });
    list = await getList(familyId, userId, input.listId);
  }
  const assigneeId = input.assigneeId !== undefined ? input.assigneeId : existing.assigneeId;
  if (list !== from || input.assigneeId !== undefined)
    await assertAssignee(familyId, assigneeId, list, input.kind ?? existing.kind);
  await assertExpense(familyId, input.expenseId);
  const finishing = input.done === true && !existing.doneAt;
  return familyWrite(familyId, async (tx, version) => {
    const [row] = await tx
      .update(todos)
      .set({
        version,
        ...columns(input, userId),
        ...(input.listId && { listId: list.id }),
        ...(input.done !== undefined && {
          doneAt: input.done ? (existing.doneAt ?? new Date()) : null,
          doneBy: input.done ? (existing.doneBy ?? userId) : null,
        }),
        // Done and declined are two ends of a request; setting one clears the other.
        ...(input.done && { declinedAt: null }),
        ...(input.declined !== undefined && {
          declinedAt: input.declined ? (existing.declinedAt ?? new Date()) : null,
          ...(input.declined && { doneAt: null, doneBy: null }),
        }),
        // The copy made below carries the repeat on, so the finished one lets go of it.
        ...(finishing && existing.repeat && { repeat: null }),
        // Only a change of person counts as being assigned, so the new assignee is told once.
        ...(input.assigneeId &&
          input.assigneeId !== existing.assigneeId && { assignedAt: new Date() }),
      })
      .where(eq(todos.id, existing.id))
      .returning();
    if (finishing && existing.repeat && makeNextCopy) await repeatTodo(tx, version, existing);
    return row;
  });
}

/** The next copy of a repeating todo, a step later than the one just ticked. */
async function repeatTodo(tx: Tx, version: number, done: typeof todos.$inferSelect) {
  const from = done.dueAt ?? new Date();
  const dueAt = nextRepeat(from, done.repeat!);
  await tx.insert(todos).values({
    version,
    listId: done.listId,
    title: done.title,
    note: done.note,
    assigneeId: done.assigneeId,
    assignedAt: done.assigneeId ? new Date() : null,
    createdBy: done.createdBy,
    repeat: done.repeat,
    important: done.important,
    steps: done.steps?.map((step) => ({ ...step, done: false })) ?? null,
    dueAt,
    // The reminder keeps its distance from the due date.
    remindAt: done.remindAt
      ? new Date(done.remindAt.getTime() + dueAt.getTime() - from.getTime())
      : null,
  });
}

/** Deletes every ticked todo of a list. */
export async function clearCompleted(familyId: string, userId: string, listId: string) {
  await getList(familyId, userId, listId);
  await familyWrite(familyId, async (tx, version) => {
    const gone = await tx
      .delete(todos)
      .where(and(eq(todos.listId, listId), isNotNull(todos.doneAt)))
      .returning({ id: todos.id });
    await tombstone(
      tx,
      familyId,
      version,
      'todo',
      gone.map((t) => t.id),
    );
  });
}

export async function deleteTodo(
  familyId: string,
  userId: string,
  todoId: string,
  role: FamilyRole = 'member',
) {
  const { row: existing, list } = await getTodo(familyId, userId, todoId, role);
  // Whoever was asked a private money request can answer it, but only its owner removes it.
  if (list.ownerId && list.ownerId !== userId) throw status(404, { error: 'No such todo' });
  await familyWrite(familyId, async (tx, version) => {
    await tx.delete(todos).where(eq(todos.id, existing.id));
    await tombstone(tx, familyId, version, 'todo', [existing.id]);
  });
}

/**
 * A todo in somebody else's personal list answers 404, same as one that does not exist, unless it is
 * assigned to this user (a private money request). A child manages only the todos they made or were
 * given.
 */
async function getTodo(familyId: string, userId: string, todoId: string, role: FamilyRole) {
  const [found] = await db
    .select({ row: todos, list: todoLists })
    .from(todos)
    .innerJoin(todoLists, eq(todoLists.id, todos.listId))
    .where(and(eq(todos.id, todoId), eq(todoLists.familyId, familyId)));
  const { row, list } = found ?? {};
  if (!row || !list || (list.ownerId && list.ownerId !== userId && row.assigneeId !== userId))
    throw status(404, { error: 'No such todo' });
  if (role === 'child' && row.createdBy !== userId && row.assigneeId !== userId) {
    throw status(403, { error: 'A child account can only change its own todos' });
  }
  return { row, list };
}
