import { sql } from 'drizzle-orm';

import type { db } from '../db/client';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Serialises one account's check-then-insert steps (a cap, a quota) until the transaction ends.
 * ponytail: hashtext can collide across accounts, which only costs a short wait.
 */
export async function lockUser(tx: Tx, userId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
}
