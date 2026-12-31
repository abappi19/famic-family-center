import { t } from 'elysia';

/** About a billion in the main unit of a two-decimal currency; keeps every sum inside what a JS number holds exactly. */
export const MAX_CENTS = 100_000_000_000;

export const expenseFields = {
  description: t.String({ minLength: 1, maxLength: 200 }),
  amountCents: t.Integer({ minimum: 1, maximum: MAX_CENTS }),
  currency: t.String({ minLength: 3, maxLength: 3 }),
  rate: t.Optional(t.Number({ exclusiveMinimum: 0, maximum: 1_000_000 })),
  categoryId: t.Optional(t.Nullable(t.String({ format: 'uuid' }))),
  paidBy: t.String({ format: 'uuid' }),
  spentAt: t.String({ format: 'date-time' }),
  note: t.Optional(t.Nullable(t.String({ maxLength: 1000 }))),
  split: t.Array(
    t.Object({
      userId: t.String({ format: 'uuid' }),
      amountCents: t.Optional(t.Integer({ minimum: 0, maximum: MAX_CENTS })),
    }),
    { minItems: 1 },
  ),
  direction: t.Optional(t.Union([t.Literal('out'), t.Literal('in'), t.Literal('transfer')])),
  walletId: t.Optional(t.Nullable(t.String({ format: 'uuid' }))),
  toWalletId: t.Optional(t.Nullable(t.String({ format: 'uuid' }))),
  labels: t.Optional(t.Array(t.String({ minLength: 1, maxLength: 30 }), { maxItems: 10 })),
  parts: t.Optional(
    t.Nullable(
      t.Array(
        t.Object({
          categoryId: t.String({ format: 'uuid' }),
          amountCents: t.Integer({ minimum: 1, maximum: MAX_CENTS }),
        }),
        { minItems: 2, maxItems: 10 },
      ),
    ),
  ),
};

export const expenseBody = t.Object(expenseFields);

// `spentAt` is the first occurrence.
export const recurrenceFields = {
  ...expenseFields,
  interval: t.Union([
    t.Literal('daily'),
    t.Literal('weekly'),
    t.Literal('monthly'),
    t.Literal('yearly'),
  ]),
  endsAt: t.Optional(t.Nullable(t.String({ format: 'date-time' }))),
  every: t.Optional(t.Integer({ minimum: 1, maximum: 365 })),
  confirm: t.Optional(t.Boolean()),
};

export const categoryFields = {
  name: t.String({ minLength: 1, maxLength: 40 }),
  emoji: t.Optional(t.String({ maxLength: 16 })),
  kind: t.Optional(t.Union([t.Literal('out'), t.Literal('in')])),
  color: t.Optional(t.Nullable(t.String({ pattern: '^#[0-9a-fA-F]{6}$' }))),
  archived: t.Optional(t.Boolean()),
  parentId: t.Optional(t.Nullable(t.String({ format: 'uuid' }))),
  sortOrder: t.Optional(t.Integer({ minimum: 0, maximum: 10_000 })),
};

export const walletFields = {
  name: t.String({ minLength: 1, maxLength: 40 }),
  emoji: t.Optional(t.String({ maxLength: 16 })),
  openingCents: t.Optional(t.Integer({ minimum: -MAX_CENTS, maximum: MAX_CENTS })),
  personal: t.Optional(t.Boolean()),
  archived: t.Optional(t.Boolean()),
  kind: t.Optional(
    t.Union([
      t.Literal('cash'),
      t.Literal('bank'),
      t.Literal('mobile'),
      t.Literal('card'),
      t.Literal('savings'),
    ]),
  ),
  creditLimitCents: t.Optional(t.Nullable(t.Integer({ minimum: 0, maximum: MAX_CENTS }))),
};

export const budgetFields = {
  categoryId: t.Optional(t.Nullable(t.String({ format: 'uuid' }))),
  userId: t.Optional(t.Nullable(t.String({ format: 'uuid' }))),
  limitCents: t.Integer({ minimum: 1, maximum: MAX_CENTS }),
  rollover: t.Optional(t.Boolean()),
};

export const settlementFields = {
  fromUser: t.String({ format: 'uuid' }),
  toUser: t.String({ format: 'uuid' }),
  amountCents: t.Integer({ minimum: 1, maximum: MAX_CENTS }),
};
