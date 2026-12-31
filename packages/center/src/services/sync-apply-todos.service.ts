import { and, eq } from 'drizzle-orm';

import { db } from '../db/client';
import { type SyncEntity, todoLists, todos } from '../db/schema';
import { type Handler, requireFields } from './sync-apply.service';
import {
  createTodo,
  createTodoList,
  deleteTodo,
  deleteTodoList,
  type TodoInput,
  updateTodo,
  updateTodoList,
} from './todo.service';

export const todoHandlers = {
  todoList: {
    exists: async (familyId, id) => {
      const [row] = await db
        .select({ id: todoLists.id })
        .from(todoLists)
        .where(and(eq(todoLists.id, id), eq(todoLists.familyId, familyId)));
      return !!row;
    },
    create: (a, id, fields) => {
      requireFields(fields, ['name', 'personal']);
      const input = fields as Parameters<typeof createTodoList>[2];
      return createTodoList(a.familyId, a.userId, input, a.role, id);
    },
    // Its name, folder and colour change; its kind and owner are fixed when it is made.
    update: async (a, id, fields) => {
      const { name, groupName, color } = fields as Parameters<typeof updateTodoList>[3];
      if (name !== undefined || groupName !== undefined || color !== undefined)
        await updateTodoList(
          a.familyId,
          a.userId,
          id,
          { name, groupName, color },
          a.role === 'admin',
        );
    },
    delete: (a, id) => deleteTodoList(a.familyId, a.userId, id, a.role === 'admin'),
  },
  todo: {
    exists: async (familyId, id) => {
      const [row] = await db
        .select({ id: todos.id })
        .from(todos)
        .innerJoin(todoLists, eq(todoLists.id, todos.listId))
        .where(and(eq(todos.id, id), eq(todoLists.familyId, familyId)));
      return !!row;
    },
    create: (a, id, fields) => {
      requireFields(fields, ['listId', 'title']);
      return createTodo(a.familyId, a.userId, String(fields.listId), fields as TodoInput, id);
    },
    // The device already made the next copy of a repeating todo when it was ticked.
    update: (a, id, fields) =>
      updateTodo(a.familyId, a.userId, id, fields, a.role, { makeNextCopy: false }),
    delete: (a, id) => deleteTodo(a.familyId, a.userId, id, a.role),
  },
} satisfies Partial<Record<SyncEntity, Handler>>;
