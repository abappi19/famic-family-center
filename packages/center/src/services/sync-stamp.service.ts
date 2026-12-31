import { eq, sql } from 'drizzle-orm';

import { db } from '../db/client';
import { families, type SyncEntity, syncTombstones } from '../db/schema';
import { status } from '../utils/http-error.util';

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Every write to a row devices sync goes through here: one transaction, and the family's next
 * change number for `fn` to put on each row it writes (`version`).
 *
 * The counter is bumped first, so the family row stays locked until commit. Writes in one family
 * therefore commit in version order, and a device that pulled up to some number can never miss a
 * row that commits later with a smaller one. Taking that lock first in every transaction also keeps
 * the lock order the same everywhere.
 */
export function familyWrite<T>(
  familyId: string,
  fn: (tx: Tx, version: number) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    const [family] = await tx
      .update(families)
      .set({ version: sql`${families.version} + 1` })
      .where(eq(families.id, familyId))
      .returning({ version: families.version });
    if (!family) throw status(404, { error: 'No such family' });
    return fn(tx, family.version);
  });
}

/** Records deleted rows so devices drop them. Call inside `familyWrite`, with its version. */
export async function tombstone(
  tx: Tx,
  familyId: string,
  version: number,
  entity: SyncEntity,
  ids: string[],
) {
  if (ids.length)
    await tx
      .insert(syncTombstones)
      .values(ids.map((rowId) => ({ familyId, entity, rowId, version })));
}
