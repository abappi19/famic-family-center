import { Elysia, t } from 'elysia';

import type { SyncEntity } from '../../../db/schema';
import { authMiddleware } from '../../../middlewares/auth.middleware';
import { requireMember } from '../../../services/family-access.service';
import { applyOps } from '../../../services/sync-apply.service';
import { pullChanges } from '../../../services/sync-feed.service';
import {
  budgetFields,
  categoryFields,
  expenseFields,
  recurrenceFields,
  settlementFields,
  walletFields,
} from './expenses/expense.schema';
import { listFields, todoFields } from './todos/todo.schema';

/** One queued change; `fields` are the REST body's, all optional, since an edit sends only what changed. */
const op = <E extends SyncEntity>(entity: E, fields: Parameters<typeof t.Object>[0]) =>
  t.Object({
    id: t.String({ minLength: 1, maxLength: 64 }),
    entity: t.Literal(entity),
    action: t.Union([t.Literal('upsert'), t.Literal('delete'), t.Literal('restore')]),
    rowId: t.String({ format: 'uuid' }),
    fields: t.Optional(t.Partial(t.Object(fields))),
  });

/**
 * A device's sync: the GET pulls what changed since its cursor, the POST pushes the changes it made
 * (offline or not), in order. The GET must stay a GET: the `family-changed` nudge follows every
 * successful non-GET request, and a pull that nudged would make every device pull forever.
 */
export const syncRoute = new Elysia({ prefix: '/sync' })
  .use(authMiddleware)
  .get(
    '/',
    async ({ user, params, query }) => {
      const { id } = params as { id: string };
      const member = await requireMember(id, user.id);
      return pullChanges(id, { id: user.id, role: member.role }, query, query.wallets === 1);
    },
    {
      query: t.Object({
        cursor: t.Numeric({ minimum: 0, default: 0 }),
        scope: t.Optional(t.String({ maxLength: 32 })),
        /** Set by apps that know wallets; an older app would trip on an entity it has no table for. */
        wallets: t.Optional(t.Numeric()),
      }),
    },
  )
  .post(
    '/',
    async ({ user, params, body }) => {
      const { id } = params as { id: string };
      const member = await requireMember(id, user.id);
      return {
        results: await applyOps({ familyId: id, userId: user.id, role: member.role }, body.ops),
      };
    },
    {
      body: t.Object({
        ops: t.Array(
          t.Union([
            op('expense', expenseFields),
            op('category', categoryFields),
            op('budget', budgetFields),
            op('recurrence', recurrenceFields),
            op('settlement', settlementFields),
            op('wallet', walletFields),
            op('todoList', listFields),
            op('todo', { ...todoFields, listId: t.String({ format: 'uuid' }) }),
          ]),
          { maxItems: 100 },
        ),
      }),
    },
  );
