import { Elysia, t } from 'elysia';

import { authMiddleware } from '../../../../middlewares/auth.middleware';
import {
  createCategory,
  deleteCategory,
  listCategories,
  updateCategory,
} from '../../../../services/expense-category.service';
import { requireAdult, requireMember } from '../../../../services/family-access.service';
import { categoryFields } from './expense.schema';

export const categoryRoutes = new Elysia({ prefix: '/families/:id/expenses' })
  .use(authMiddleware)
  .get('/categories', async ({ user, params }) => {
    await requireMember(params.id, user.id);
    return { categories: await listCategories(params.id) };
  })
  .post(
    '/categories',
    async ({ user, params, body }) => {
      await requireAdult(params.id, user.id);
      return { category: await createCategory(params.id, body) };
    },
    {
      body: t.Object(categoryFields),
    },
  )
  .patch(
    '/categories/:categoryId',
    async ({ user, params, body }) => {
      await requireAdult(params.id, user.id);
      return { category: await updateCategory(params.id, params.categoryId, body) };
    },
    {
      body: t.Partial(t.Object(categoryFields)),
    },
  )
  .delete('/categories/:categoryId', async ({ user, params }) => {
    await requireAdult(params.id, user.id);
    await deleteCategory(params.id, params.categoryId);
    return { ok: true };
  });
