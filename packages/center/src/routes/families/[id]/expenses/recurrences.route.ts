import { Elysia, t } from 'elysia';

import { authMiddleware } from '../../../../middlewares/auth.middleware';
import {
  createRecurrence,
  deleteRecurrence,
  listRecurrences,
  updateRecurrence,
} from '../../../../services/expense-recurrence.service';
import { expenseVisibility } from '../../../../services/expense-visibility.service';
import { requireAdult, requireMember } from '../../../../services/family-access.service';
import { recurrenceFields } from './expense.schema';

const recurrenceBody = t.Object(recurrenceFields);

export const recurrenceRoutes = new Elysia({ prefix: '/families/:id/expenses/recurrences' })
  .use(authMiddleware)
  .get('/', async ({ user, params }) => {
    await requireMember(params.id, user.id);
    return {
      recurrences: await listRecurrences(params.id, await expenseVisibility(params.id, user.id)),
    };
  })
  .post(
    '/',
    async ({ user, params, body }) => {
      await requireAdult(params.id, user.id);
      return { recurrence: await createRecurrence(params.id, user.id, body) };
    },
    { body: recurrenceBody },
  )
  .put(
    '/:recurrenceId',
    async ({ user, params, body }) => {
      await requireAdult(params.id, user.id);
      return { recurrence: await updateRecurrence(params.id, params.recurrenceId, body) };
    },
    { body: recurrenceBody },
  )
  .delete('/:recurrenceId', async ({ user, params }) => {
    await requireAdult(params.id, user.id);
    await deleteRecurrence(params.id, params.recurrenceId);
    return { ok: true };
  });
