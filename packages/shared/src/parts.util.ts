import { allocate } from './split.util';

export type CategoryPart = { categoryId: string; amountCents: number };

/**
 * Each category's part of an entry in the family currency: the whole amount in its one category,
 * or the split's parts converted with the largest-remainder method, so they add up to the unit.
 */
export function categoryShares(e: {
  categoryId: string | null;
  baseAmountCents: number;
  parts?: CategoryPart[] | null;
}): { categoryId: string | null; cents: number }[] {
  if (!e.parts?.length) return [{ categoryId: e.categoryId, cents: e.baseAmountCents }];
  return allocate(
    e.baseAmountCents,
    e.parts.map((p) => ({ userId: p.categoryId, amountCents: p.amountCents })),
  ).map((s) => ({ categoryId: s.userId, cents: s.amountCents }));
}
