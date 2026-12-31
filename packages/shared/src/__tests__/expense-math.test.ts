import { describe, expect, it } from 'vitest';

import { budgetSpent, budgetState } from '../budget.util';
import { nextOccurrence } from '../recurrence.util';
import { allocate, resolveSplit, splitEqually } from '../split.util';
import { settle, summarize } from '../summary.util';

const sum = (xs: { amountCents: number }[]) => xs.reduce((t, x) => t + x.amountCents, 0);

describe('splitEqually', () => {
  it('always adds up to the total', () => {
    for (const [total, n] of [
      [100, 3],
      [1, 4],
      [999, 7],
      [0, 2],
    ] as const) {
      const ids = Array.from({ length: n }, (_, i) => `u${i}`);
      expect(sum(splitEqually(total, ids))).toBe(total);
    }
  });

  it('gives leftover cents to the first ids and is stable', () => {
    expect(splitEqually(100, ['b', 'a', 'c']).map((s) => s.amountCents)).toEqual([34, 33, 33]);
  });
});

describe('resolveSplit', () => {
  it('splits equally when no amounts are given', () => {
    expect(resolveSplit(10, [{ userId: 'a' }, { userId: 'b' }])).toEqual({
      shares: [
        { userId: 'a', amountCents: 5 },
        { userId: 'b', amountCents: 5 },
      ],
    });
  });

  it('accepts custom amounts that add up', () => {
    const r = resolveSplit(10, [
      { userId: 'a', amountCents: 7 },
      { userId: 'b', amountCents: 3 },
    ]);
    expect('shares' in r && sum(r.shares)).toBe(10);
  });

  it.each([
    [
      [
        { userId: 'a', amountCents: 7 },
        { userId: 'b', amountCents: 2 },
      ],
    ],
    [[{ userId: 'a', amountCents: 7 }, { userId: 'b' }]],
    [[{ userId: 'a' }, { userId: 'a' }]],
    [[]],
    [
      [
        { userId: 'a', amountCents: 15 },
        { userId: 'b', amountCents: -5 },
      ],
    ],
    [
      [
        { userId: 'a', amountCents: 5.5 },
        { userId: 'b', amountCents: 4.5 },
      ],
    ],
  ])('rejects %j', (split) => {
    expect(resolveSplit(10, split)).toHaveProperty('error');
  });
});

describe('summarize', () => {
  const d = (s: string) => new Date(s);
  const expenses = [
    {
      amountCents: 3000,
      categoryId: 'food',
      paidBy: 'a',
      spentAt: d('2026-11-30T23:00:00Z'),
      shares: splitEqually(3000, ['a', 'b', 'c']),
    },
    {
      amountCents: 1000,
      categoryId: null,
      paidBy: 'b',
      spentAt: d('2026-12-02T10:00:00Z'),
      shares: splitEqually(1000, ['a', 'b']),
    },
  ];
  const s = summarize(expenses);

  it('totals by category and month', () => {
    expect(s.totalCents).toBe(4000);
    expect(s.byCategory).toEqual([
      { categoryId: 'food', amountCents: 3000 },
      { categoryId: null, amountCents: 1000 },
    ]);
    expect(s.byMonth).toEqual([
      { month: '2026-11', amountCents: 3000 },
      { month: '2026-12', amountCents: 1000 },
    ]);
  });

  it('computes paid, owed and balance per member; balances net to zero', () => {
    const a = s.byMember.find((m) => m.userId === 'a');
    expect(a).toEqual({ userId: 'a', paid: 3000, owed: 1500, balance: 1500 });
    expect(s.byMember.reduce((t, m) => t + m.balance, 0)).toBe(0);
  });

  it('settles every balance to zero', () => {
    const net = new Map(s.byMember.map((m) => [m.userId, m.balance]));
    for (const t of s.settlements) {
      net.set(t.from, (net.get(t.from) ?? 0) + t.amountCents);
      net.set(t.to, (net.get(t.to) ?? 0) - t.amountCents);
    }
    expect([...net.values()].every((v) => v === 0)).toBe(true);
  });

  it('sums income apart and leaves transfers out of totals and balances', () => {
    const at = d('2026-12-05T10:00:00Z');
    const withMoney = summarize([
      ...expenses,
      {
        amountCents: 50000,
        categoryId: null,
        paidBy: 'a',
        spentAt: at,
        shares: [],
        direction: 'in',
      },
      {
        amountCents: 2000,
        categoryId: null,
        paidBy: 'b',
        spentAt: at,
        shares: [{ userId: 'a', amountCents: 2000 }],
        direction: 'transfer',
      },
    ]);
    expect(withMoney.totalCents).toBe(4000);
    expect(withMoney.incomeCents).toBe(50000);
    expect(withMoney.byMonth).toEqual(s.byMonth);
    expect(withMoney.byMember).toEqual(s.byMember);
  });
});

describe('settle', () => {
  it('counts recorded payments', () => {
    const r = summarize(
      [
        {
          amountCents: 1000,
          categoryId: null,
          paidBy: 'a',
          spentAt: new Date(),
          shares: splitEqually(1000, ['a', 'b']),
        },
      ],
      [{ from: 'b', to: 'a', amountCents: 500 }],
    );
    expect(r.settlements).toEqual([]);
    expect(r.byMember.find((m) => m.userId === 'a')?.paid).toBe(1000);
  });

  it('uses the fewest payments for a simple chain', () => {
    expect(
      settle([
        { userId: 'a', balance: 10 },
        { userId: 'b', balance: -4 },
        { userId: 'c', balance: -6 },
      ]),
    ).toHaveLength(2);
  });

  it('pairs the biggest debtor with the biggest creditor first', () => {
    expect(
      settle([
        { userId: 'a', balance: 1 },
        { userId: 'b', balance: 9 },
        { userId: 'c', balance: -9 },
        { userId: 'd', balance: -1 },
      ]),
    ).toEqual([
      { from: 'c', to: 'b', amountCents: 9 },
      { from: 'd', to: 'a', amountCents: 1 },
    ]);
  });
});

describe('allocate', () => {
  it('converts shares so they add up to the converted total', () => {
    const shares = splitEqually(1000, ['a', 'b', 'c']);
    for (const base of [1, 333, 1234, 99999]) expect(sum(allocate(base, shares))).toBe(base);
  });

  it('keeps proportions for custom shares', () => {
    expect(
      allocate(2000, [
        { userId: 'a', amountCents: 750 },
        { userId: 'b', amountCents: 250 },
      ]).map((s) => s.amountCents),
    ).toEqual([1500, 500]);
  });
});

describe('budgets', () => {
  const e = [
    {
      categoryId: 'food',
      baseAmountCents: 1000,
      shares: [
        { userId: 'a', baseAmountCents: 600 },
        { userId: 'b', baseAmountCents: 400 },
      ],
    },
    { categoryId: 'fun', baseAmountCents: 500, shares: [{ userId: 'a', baseAmountCents: 500 }] },
  ];
  it('counts a category, a member, and both', () => {
    expect(budgetSpent({ categoryId: 'food', userId: null, limitCents: 0 }, e)).toBe(1000);
    expect(budgetSpent({ categoryId: null, userId: 'a', limitCents: 0 }, e)).toBe(1100);
    expect(budgetSpent({ categoryId: 'food', userId: 'a', limitCents: 0 }, e)).toBe(600);
  });
  it('counts only spending', () => {
    const income = { ...e[1]!, direction: 'in' as const };
    expect(budgetSpent({ categoryId: null, userId: 'a', limitCents: 0 }, [...e, income])).toBe(
      1100,
    );
  });
  it('warns from 80 percent and flags over', () => {
    expect([
      budgetState(79, 100),
      budgetState(80, 100),
      budgetState(100, 100),
      budgetState(101, 100),
    ]).toEqual(['ok', 'warning', 'warning', 'over']);
  });
});

describe('nextOccurrence', () => {
  it('steps by week, month and year, clamping month ends', () => {
    expect(nextOccurrence(new Date('2026-12-27T08:00:00Z'), 'weekly').toISOString()).toBe(
      '2027-01-03T08:00:00.000Z',
    );
    expect(nextOccurrence(new Date('2026-12-27T08:00:00Z'), 'monthly').toISOString()).toBe(
      '2027-01-27T08:00:00.000Z',
    );
    expect(nextOccurrence(new Date('2027-01-31T08:00:00Z'), 'monthly').toISOString()).toBe(
      '2027-02-28T08:00:00.000Z',
    );
    expect(nextOccurrence(new Date('2028-02-29T08:00:00Z'), 'yearly').toISOString()).toBe(
      '2029-02-28T08:00:00.000Z',
    );
  });

  it('steps weekdays from Sunday to Thursday, skipping Friday and Saturday', () => {
    // 2027-01-07 is a Thursday.
    expect(nextOccurrence(new Date('2027-01-07T03:00:00Z'), 'weekdays').toISOString()).toBe(
      '2027-01-10T03:00:00.000Z',
    );
    expect(nextOccurrence(new Date('2027-01-10T03:00:00Z'), 'weekdays').toISOString()).toBe(
      '2027-01-11T03:00:00.000Z',
    );
  });
});
