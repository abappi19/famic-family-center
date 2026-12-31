import { describe, expect, it } from 'vitest';

import { budgetSpent, rolledLimit } from '../budget.util';
import { categoryShares } from '../parts.util';
import { summarize } from '../summary.util';

const split = {
  categoryId: 'food',
  baseAmountCents: 1000,
  // 30.00 in the entry's own currency, 1000 in the family's: the parts are weights.
  parts: [
    { categoryId: 'food', amountCents: 2000 },
    { categoryId: 'home', amountCents: 1000 },
  ],
  shares: [
    { userId: 'a', baseAmountCents: 500 },
    { userId: 'b', baseAmountCents: 500 },
  ],
};

describe('categoryShares', () => {
  it('converts the parts so they add up to the family-currency amount', () => {
    expect(categoryShares(split)).toEqual([
      { categoryId: 'food', cents: 667 },
      { categoryId: 'home', cents: 333 },
    ]);
  });

  it('keeps an entry in one category whole', () => {
    expect(categoryShares({ categoryId: 'bus', baseAmountCents: 50 })).toEqual([
      { categoryId: 'bus', cents: 50 },
    ]);
  });
});

describe('budgets with parts, overall budgets and rollover', () => {
  it('counts only a category’s part of a split entry', () => {
    expect(budgetSpent({ categoryId: 'home', userId: null, limitCents: 1 }, [split])).toBe(333);
  });

  it('prorates a person’s share of a category’s part', () => {
    expect(budgetSpent({ categoryId: 'food', userId: 'a', limitCents: 1 }, [split])).toBe(334);
  });

  it('counts all spending in the overall budget, and no income', () => {
    const income = { ...split, direction: 'in' as const };
    expect(budgetSpent({ categoryId: null, userId: null, limitCents: 1 }, [split, income])).toBe(
      1000,
    );
  });

  it('adds last month’s unused part, or takes off its overspend', () => {
    expect(rolledLimit(10_000, 7_000)).toBe(13_000);
    expect(rolledLimit(10_000, 12_500)).toBe(7_500);
  });
});

describe('summarize with parts', () => {
  it('splits a split entry across its categories', () => {
    const totals = summarize([
      {
        amountCents: 1000,
        categoryId: 'food',
        paidBy: 'a',
        spentAt: new Date('2026-12-01T10:00:00Z'),
        shares: [{ userId: 'a', amountCents: 1000 }],
        parts: split.parts,
      },
    ]);
    expect(totals.byCategory).toEqual([
      { categoryId: 'food', amountCents: 667 },
      { categoryId: 'home', amountCents: 333 },
    ]);
  });
});
