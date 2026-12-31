import { CUSTOM_REPEAT } from '@famic/shared';
import { t } from 'elysia';

import { MAX_CENTS } from '../expenses/expense.schema';

export const todoFields = {
  title: t.String({ minLength: 1, maxLength: 200 }),
  note: t.Optional(t.Nullable(t.String({ maxLength: 2000 }))),
  assigneeId: t.Optional(t.Nullable(t.String({ format: 'uuid' }))),
  dueAt: t.Optional(t.Nullable(t.String({ format: 'date-time' }))),
  remindAt: t.Optional(t.Nullable(t.String({ format: 'date-time' }))),
  done: t.Optional(t.Boolean()),
  repeat: t.Optional(
    t.Nullable(
      t.Union([
        t.Literal('daily'),
        t.Literal('weekdays'),
        t.Literal('weekly'),
        t.Literal('monthly'),
        t.Literal('yearly'),
        // Every N days, weeks (on chosen weekdays), months or years: `CUSTOM_REPEAT` in @famic/shared.
        t.Unsafe<`every:${string}`>(t.String({ pattern: CUSTOM_REPEAT.source })),
      ]),
    ),
  ),
  kind: t.Optional(
    t.Nullable(
      t.Union([
        t.Literal('buy'),
        t.Literal('treat'),
        t.Literal('money'),
        t.Literal('task'),
        t.Literal('order'),
      ]),
    ),
  ),
  amountCents: t.Optional(t.Nullable(t.Integer({ minimum: 1, maximum: MAX_CENTS }))),
  expenseId: t.Optional(t.Nullable(t.String({ format: 'uuid' }))),
  declined: t.Optional(t.Boolean()),
  important: t.Optional(t.Boolean()),
  position: t.Optional(t.Nullable(t.Number())),
  /** The one asked is on it; false takes that back. */
  started: t.Optional(t.Boolean()),
  /** Moves it to another list the caller can see (on an edit only). */
  listId: t.Optional(t.String({ format: 'uuid' })),
  /** The caller's local day, or null to take it out of their My Day. */
  myDay: t.Optional(t.Nullable(t.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' }))),
  steps: t.Optional(
    t.Nullable(
      t.Array(
        t.Object({
          id: t.String({ minLength: 1, maxLength: 40 }),
          title: t.String({ minLength: 1, maxLength: 200 }),
          done: t.Boolean(),
          priceCents: t.Optional(t.Integer({ minimum: 1, maximum: MAX_CENTS })),
        }),
        { maxItems: 50 },
      ),
    ),
  ),
};

const listLook = {
  groupName: t.Optional(t.Nullable(t.String({ minLength: 1, maxLength: 40 }))),
  color: t.Optional(t.Nullable(t.String({ pattern: '^[a-z]{1,16}$' }))),
};

export const listFields = {
  name: t.String({ minLength: 1, maxLength: 80 }),
  personal: t.Boolean(),
  kind: t.Optional(t.Union([t.Literal('todo'), t.Literal('shopping')])),
  ...listLook,
};

/** What an edit of a list may change: its name, folder and colour. Kind and owner are fixed. */
export const listEditFields = {
  name: t.Optional(t.String({ minLength: 1, maxLength: 80 })),
  ...listLook,
};
