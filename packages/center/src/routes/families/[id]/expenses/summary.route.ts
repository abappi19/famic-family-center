import { Elysia, t } from 'elysia';

import { authMiddleware } from '../../../../middlewares/auth.middleware';
import { materializeRecurrences } from '../../../../services/expense-recurrence.service';
import { expenseSummary } from '../../../../services/expense-summary.service';
import { expenseVisibility } from '../../../../services/expense-visibility.service';
import { requireMember } from '../../../../services/family-access.service';

export const expenseSummaryRoute = new Elysia({ prefix: '/families/:id/expenses' })
  .use(authMiddleware)
  .get(
    '/summary',
    async ({ user, params, query }) => {
      await requireMember(params.id, user.id);
      await materializeRecurrences(params.id);
      return expenseSummary(params.id, query, await expenseVisibility(params.id, user.id));
    },
    {
      query: t.Object({
        from: t.Optional(t.String({ format: 'date-time' })),
        to: t.Optional(t.String({ format: 'date-time' })),
      }),
    },
  );
