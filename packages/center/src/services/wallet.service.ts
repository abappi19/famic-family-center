import { and, eq, isNull } from 'drizzle-orm';

import { db } from '../db/client';
import { type WalletKind, wallets } from '../db/schema';
import { familyWrite } from './sync-stamp.service';
import { status } from '../utils/http-error.util';

export type WalletInput = {
  name?: string;
  emoji?: string;
  openingCents?: number;
  /** Only the person who made it sees it. Set when it is made; never moves to someone else. */
  personal?: boolean;
  archived?: boolean;
  kind?: WalletKind;
  creditLimitCents?: number | null;
};

const columns = ({ name, emoji, openingCents, archived, kind, creditLimitCents }: WalletInput) => ({
  name,
  emoji,
  openingCents,
  kind,
  creditLimitCents,
  archivedAt: archived === undefined ? undefined : archived ? new Date() : null,
});

/**
 * A family's first look makes its "Cash" wallet, where entries with no wallet count (those from
 * before wallets, and those an older app adds).
 */
export async function ensureWallet(familyId: string) {
  const [any] = await db
    .select({ id: wallets.id })
    .from(wallets)
    .where(and(eq(wallets.familyId, familyId), isNull(wallets.ownerId)))
    .limit(1);
  if (any) return;
  await familyWrite(familyId, (tx, version) =>
    tx.insert(wallets).values({ familyId, version, name: 'Cash', emoji: '💵' }),
  );
}

export async function createWallet(
  familyId: string,
  userId: string,
  input: WalletInput & { name: string },
  id?: string,
) {
  const [row] = await familyWrite(familyId, (tx, version) =>
    tx
      .insert(wallets)
      .values({
        ...columns(input),
        name: input.name,
        ownerId: input.personal ? userId : null,
        id,
        familyId,
        version,
      })
      .returning(),
  );
  return row;
}

/** Somebody's personal wallet is theirs alone to change. */
export async function updateWallet(
  familyId: string,
  userId: string,
  id: string,
  input: WalletInput,
) {
  const [current] = await db
    .select({ ownerId: wallets.ownerId })
    .from(wallets)
    .where(and(eq(wallets.id, id), eq(wallets.familyId, familyId)));
  if (!current || (current.ownerId && current.ownerId !== userId))
    throw status(404, { error: 'No such wallet' });
  const [row] = await familyWrite(familyId, (tx, version) =>
    tx
      .update(wallets)
      .set({ ...columns(input), version })
      .where(eq(wallets.id, id))
      .returning(),
  );
  return row;
}
