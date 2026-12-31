import { Elysia, status, t } from 'elysia';

import { authMiddleware } from '../../../../middlewares/auth.middleware';
import { requireMember } from '../../../../services/family-access.service';
import {
  clearCompleted,
  createTodoList,
  deleteTodoList,
  listTodoLists,
  updateTodoList,
} from '../../../../services/todo.service';
import { listEditFields, listFields } from './todo.schema';

export const todoListRoutes = new Elysia({ prefix: '/families/:id/todos' })
  .use(authMiddleware)
  .get('/lists', async ({ user, params }) => {
    await requireMember(params.id, user.id);
    return { lists: await listTodoLists(params.id, user.id) };
  })
  .post(
    '/lists',
    async ({ user, params, body }) => {
      const { role } = await requireMember(params.id, user.id);
      return { list: await createTodoList(params.id, user.id, body, role) };
    },
    {
      body: t.Object(listFields),
    },
  )
  .patch(
    '/lists/:listId',
    async ({ user, params, body }) => {
      const member = await requireMember(params.id, user.id);
      return {
        list: await updateTodoList(
          params.id,
          user.id,
          params.listId,
          body,
          member.role === 'admin',
        ),
      };
    },
    { body: t.Object(listEditFields, { minProperties: 1 }) },
  )
  .delete('/lists/:listId/completed', async ({ user, params }) => {
    const { role } = await requireMember(params.id, user.id);
    if (role === 'child') throw status(403, { error: 'A child account cannot clear a list' });
    await clearCompleted(params.id, user.id, params.listId);
    return { ok: true };
  })
  .delete('/lists/:listId', async ({ user, params }) => {
    const member = await requireMember(params.id, user.id);
    await deleteTodoList(params.id, user.id, params.listId, member.role === 'admin');
    return { ok: true };
  });
