export type Share = { userId: string; amountCents: number };

/** Equal parts whose sum is exactly `totalCents`; the leftover cents go to the first people in id order. */
export function splitEqually(totalCents: number, userIds: string[]): Share[] {
  const ids = [...new Set(userIds)].sort();
  const base = Math.floor(totalCents / ids.length);
  const leftover = totalCents - base * ids.length;
  return ids.map((userId, i) => ({ userId, amountCents: base + (i < leftover ? 1 : 0) }));
}

/**
 * Turns what the client sent into the stored shares.
 *
 * A split with no amounts is equal; one with amounts must add up to the total. Returns an error
 * message rather than throwing so the route can answer 400 with it.
 */
export function resolveSplit(
  totalCents: number,
  split: { userId: string; amountCents?: number }[],
): { shares: Share[] } | { error: string } {
  if (split.length === 0) return { error: 'An expense needs at least one person it was for' };
  if (new Set(split.map((s) => s.userId)).size !== split.length) {
    return { error: 'A person can appear only once in a split' };
  }

  if (split.every((s) => s.amountCents === undefined)) {
    return {
      shares: splitEqually(
        totalCents,
        split.map((s) => s.userId),
      ),
    };
  }

  if (split.some((s) => s.amountCents === undefined)) {
    return { error: 'Give an amount for every person, or for none to split equally' };
  }

  if (split.some((s) => !Number.isInteger(s.amountCents) || (s.amountCents as number) < 0)) {
    return { error: 'Shares must be whole, non-negative amounts' };
  }

  const shares = split.map((s) => ({ userId: s.userId, amountCents: s.amountCents as number }));
  const sum = shares.reduce((total, s) => total + s.amountCents, 0);
  if (sum !== totalCents) return { error: 'The shares must add up to the amount' };

  return { shares };
}

/**
 * Re-expresses shares in another currency: each part is proportional to the original, and the
 * leftover units go to the biggest fractional remainders so the parts add up to `baseTotal` exactly.
 */
export function allocate(baseTotal: number, shares: Share[]): Share[] {
  const weight = shares.reduce((t, s) => t + BigInt(s.amountCents), 0n);
  if (weight === 0n)
    return splitEqually(
      baseTotal,
      shares.map((s) => s.userId),
    );

  const parts = shares.map((s) => {
    const scaled = BigInt(baseTotal) * BigInt(s.amountCents);
    return { userId: s.userId, floor: scaled / weight, rest: scaled % weight };
  });
  const leftover = baseTotal - parts.reduce((t, p) => t + Number(p.floor), 0);
  const byRest = [...parts].sort((a, b) => (b.rest > a.rest ? 1 : b.rest < a.rest ? -1 : 0));
  const bonus = new Set(byRest.slice(0, leftover).map((p) => p.userId));

  return parts.map((p) => ({
    userId: p.userId,
    amountCents: Number(p.floor) + (bonus.has(p.userId) ? 1 : 0),
  }));
}
