import { Elysia, t } from 'elysia';

import { authMiddleware } from '../../../../middlewares/auth.middleware';
import { createExpense, listExpenses } from '../../../../services/expense.service';
import { materializeRecurrences } from '../../../../services/expense-recurrence.service';
import { expenseVisibility } from '../../../../services/expense-visibility.service';
import { requireAdult, requireMember } from '../../../../services/family-access.service';
import { expenseBody } from './expense.schema';

const date = t.Optional(t.String({ format: 'date-time' }));
const uuid = t.Optional(t.String({ format: 'uuid' }));

export const expenseCrudRoutes = new Elysia({ prefix: '/families/:id/expenses' })
  .use(authMiddleware)
  .get(
    '/',
    async ({ user, params, query }) => {
      await requireMember(params.id, user.id);
      await materializeRecurrences(params.id);
      const visibleTo = await expenseVisibility(params.id, user.id);
      return { expenses: await listExpenses(params.id, { ...query, visibleTo }) };
    },
    {
      query: t.Object({
        from: date,
        to: date,
        before: date,
        categoryId: uuid,
        paidBy: uuid,
        memberId: uuid,
        limit: t.Optional(t.Numeric({ minimum: 1, maximum: 200 })),
      }),
    },
  )
  .post(
    '/',
    async ({ user, params, body }) => {
      await requireAdult(params.id, user.id);
      return { expense: await createExpense(params.id, user.id, body) };
    },
    { body: expenseBody },
  );
