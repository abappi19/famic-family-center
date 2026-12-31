import { and, asc, eq, isNull, or } from 'drizzle-orm';

import { db } from '../db/client';
import { type FamilyRole, todoLists, todos } from '../db/schema';
import { familyWrite, tombstone } from './sync-stamp.service';
import { status } from '../utils/http-error.util';

/** Family lists, plus the personal lists of this user only. */
const visibleLists = (familyId: string, userId: string) =>
  and(
    eq(todoLists.familyId, familyId),
    or(isNull(todoLists.ownerId), eq(todoLists.ownerId, userId)),
  );

export function listTodoLists(familyId: string, userId: string) {
  return db
    .select()
    .from(todoLists)
    .where(visibleLists(familyId, userId))
    .orderBy(asc(todoLists.createdAt));
}

export async function createTodoList(
  familyId: string,
  userId: string,
  input: { name: string; personal: boolean; kind?: 'todo' | 'shopping' } & TodoListLook,
  role: FamilyRole = 'member',
  id?: string,
) {
  if (role === 'child' && !input.personal) {
    throw status(403, { error: 'A child account can only add personal lists' });
  }
  const [row] = await familyWrite(familyId, (tx, version) =>
    tx
      .insert(todoLists)
      .values({
        id,
        familyId,
        name: input.name,
        kind: input.kind ?? 'todo',
        ownerId: input.personal ? userId : null,
        groupName: input.groupName ?? null,
        color: input.color ?? null,
        version,
      })
      .returning(),
  );
  return row;
}

export async function getList(familyId: string, userId: string, listId: string) {
  const [row] = await db
    .select()
    .from(todoLists)
    .where(and(eq(todoLists.id, listId), visibleLists(familyId, userId)));
  if (!row) throw status(404, { error: 'No such list' });
  return row;
}

export async function deleteTodoList(
  familyId: string,
  userId: string,
  listId: string,
  isAdmin: boolean,
) {
  const list = await getList(familyId, userId, listId);
  if (!list.ownerId && !isAdmin)
    throw status(403, { error: 'Only a family admin can delete a family list' });
  // Its todos are deleted here rather than by the foreign key, so they get tombstones too.
  await familyWrite(familyId, async (tx, version) => {
    const gone = await tx.delete(todos).where(eq(todos.listId, listId)).returning({ id: todos.id });
    await tx.delete(todoLists).where(eq(todoLists.id, listId));
    await tombstone(
      tx,
      familyId,
      version,
      'todo',
      gone.map((t) => t.id),
    );
    await tombstone(tx, familyId, version, 'todoList', [listId]);
  });
}

export type TodoListLook = { groupName?: string | null; color?: string | null };

/** Renames a list, or moves it to another folder or colour. */
export async function updateTodoList(
  familyId: string,
  userId: string,
  listId: string,
  input: { name?: string } & TodoListLook,
  isAdmin: boolean,
) {
  const list = await getList(familyId, userId, listId);
  if (!list.ownerId && !isAdmin)
    throw status(403, { error: 'Only a family admin can change a family list' });
  const [row] = await familyWrite(familyId, (tx, version) =>
    tx
      .update(todoLists)
      .set({
        version,
        ...(input.name !== undefined && { name: input.name }),
        ...(input.groupName !== undefined && { groupName: input.groupName }),
        ...(input.color !== undefined && { color: input.color }),
      })
      .where(eq(todoLists.id, listId))
      .returning(),
  );
  return row;
}
