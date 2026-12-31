import { Elysia, t } from 'elysia';

import { authMiddleware } from '../../../../middlewares/auth.middleware';
import { requireMember } from '../../../../services/family-access.service';
import { createTodo, listTodos } from '../../../../services/todo.service';
import { todoFields } from './todo.schema';

export const todoCrudRoutes = new Elysia({ prefix: '/families/:id/todos' })
  .use(authMiddleware)
  .get(
    '/',
    async ({ user, params, query }) => {
      await requireMember(params.id, user.id);
      return { todos: await listTodos(params.id, user.id, query) };
    },
    {
      query: t.Object({
        listId: t.Optional(t.String({ format: 'uuid' })),
        assigneeId: t.Optional(t.String({ format: 'uuid' })),
        done: t.Optional(t.BooleanString()),
      }),
    },
  )
  .post(
    '/',
    async ({ user, params, body }) => {
      await requireMember(params.id, user.id);
      const { listId, ...input } = body;
      return { todo: await createTodo(params.id, user.id, listId, input) };
    },
    { body: t.Object({ ...todoFields, listId: t.String({ format: 'uuid' }) }) },
  );
