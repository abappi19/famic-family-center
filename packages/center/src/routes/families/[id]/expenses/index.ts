import { Elysia } from 'elysia';

import { expenseIdRoute } from './[expenseId].route';
import { budgetRoutes } from './budgets.route';
import { categoryRoutes } from './categories.route';
import { expenseCrudRoutes } from './expenses.route';
import { recurrenceRoutes } from './recurrences.route';
import { settlementRoutes } from './settlements.route';
import { expenseSummaryRoute } from './summary.route';

/** Static paths (`/summary`, `/categories`...) are registered before `/:expenseId`, which would swallow them. */
export const expenseRoutes = new Elysia()
  .use(expenseSummaryRoute)
  .use(categoryRoutes)
  .use(recurrenceRoutes)
  .use(budgetRoutes)
  .use(settlementRoutes)
  .use(expenseCrudRoutes)
  .use(expenseIdRoute);
