import { Elysia } from 'elysia';

import { authMiddleware } from '../../../../middlewares/auth.middleware';
import {
  authorizeExpenseEdit,
  deleteExpense,
  updateExpense,
} from '../../../../services/expense.service';
import { expenseBody } from './expense.schema';

export const expenseIdRoute = new Elysia({ prefix: '/families/:id/expenses' })
  .use(authMiddleware)
  .put(
    '/:expenseId',
    async ({ user, params, body }) => {
      await authorizeExpenseEdit(params.id, params.expenseId, user.id);
      return { expense: await updateExpense(params.id, params.expenseId, body) };
    },
    { body: expenseBody },
  )
  .delete('/:expenseId', async ({ user, params }) => {
    await authorizeExpenseEdit(params.id, params.expenseId, user.id);
    await deleteExpense(params.id, params.expenseId);
    return { ok: true };
  });
