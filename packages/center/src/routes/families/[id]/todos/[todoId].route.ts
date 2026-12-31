import { Elysia, t } from 'elysia';

import { authMiddleware } from '../../../../middlewares/auth.middleware';
import { requireMember } from '../../../../services/family-access.service';
import { deleteTodo, updateTodo } from '../../../../services/todo.service';
import { todoFields } from './todo.schema';

export const todoIdRoute = new Elysia({ prefix: '/families/:id/todos' })
  .use(authMiddleware)
  .patch(
    '/:todoId',
    async ({ user, params, body }) => {
      const { role } = await requireMember(params.id, user.id);
      return { todo: await updateTodo(params.id, user.id, params.todoId, body, role) };
    },
    { body: t.Partial(t.Object(todoFields), { minProperties: 1 }) },
  )
  .delete('/:todoId', async ({ user, params }) => {
    const { role } = await requireMember(params.id, user.id);
    await deleteTodo(params.id, user.id, params.todoId, role);
    return { ok: true };
  });
