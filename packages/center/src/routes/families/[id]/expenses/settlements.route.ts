import { Elysia, t } from 'elysia';

import { authMiddleware } from '../../../../middlewares/auth.middleware';
import {
  deleteSettlement,
  listSettlements,
  recordSettlement,
} from '../../../../services/expense-settlement.service';
import { requireAdult, requireMember } from '../../../../services/family-access.service';
import { expenseVisibility } from '../../../../services/expense-visibility.service';
import { settlementFields } from './expense.schema';

export const settlementRoutes = new Elysia({ prefix: '/families/:id/expenses/settlements' })
  .use(authMiddleware)
  .get('/', async ({ user, params }) => {
    await requireMember(params.id, user.id);
    return {
      settlements: await listSettlements(params.id, await expenseVisibility(params.id, user.id)),
    };
  })
  .post(
    '/',
    async ({ user, params, body }) => {
      const member = await requireAdult(params.id, user.id);
      return {
        settlement: await recordSettlement(params.id, user.id, body, member.role === 'admin'),
      };
    },
    {
      body: t.Object(settlementFields),
    },
  )
  .delete('/:settlementId', async ({ user, params }) => {
    const member = await requireAdult(params.id, user.id);
    await deleteSettlement(params.id, params.settlementId, user.id, member.role === 'admin');
    return { ok: true };
  });
