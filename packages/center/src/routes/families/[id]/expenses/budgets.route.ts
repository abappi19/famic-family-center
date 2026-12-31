import { Elysia, t } from 'elysia';

import { authMiddleware } from '../../../../middlewares/auth.middleware';
import { deleteBudget, setBudget } from '../../../../services/expense-budget.service';
import { listBudgets } from '../../../../services/expense-summary.service';
import { expenseVisibility } from '../../../../services/expense-visibility.service';
import { requireAdult } from '../../../../services/family-access.service';
import { budgetFields } from './expense.schema';

export const budgetRoutes = new Elysia({ prefix: '/families/:id/expenses/budgets' })
  .use(authMiddleware)
  .get(
    '/',
    async ({ user, params, query }) => {
      await requireAdult(params.id, user.id);
      return {
        budgets: await listBudgets(
          params.id,
          query.month ?? new Date().toISOString().slice(0, 7),
          await expenseVisibility(params.id, user.id),
        ),
      };
    },
    { query: t.Object({ month: t.Optional(t.String({ pattern: '^\\d{4}-(0[1-9]|1[0-2])$' })) }) },
  )
  .put(
    '/',
    async ({ user, params, body }) => {
      await requireAdult(params.id, user.id);
      return { budget: await setBudget(params.id, body) };
    },
    {
      body: t.Object(budgetFields),
    },
  )
  .delete('/:budgetId', async ({ user, params }) => {
    await requireAdult(params.id, user.id);
    await deleteBudget(params.id, params.budgetId);
    return { ok: true };
  });
