import { eq } from 'drizzle-orm';

import { db } from '../db/client';
import { backupKeys } from '../db/schema';

/** Null before the first backup: the phone then makes one, a restore says there is none. */
export async function readBackupKey(userId: string) {
  const [row] = await db.select().from(backupKeys).where(eq(backupKeys.userId, userId));
  return row?.key ?? null;
}

/** Stores the key only if the account has none, and returns the one kept, so two phones agree. */
export async function storeBackupKey(userId: string, key: string) {
  await db.insert(backupKeys).values({ userId, key }).onConflictDoNothing();
  return (await readBackupKey(userId))!;
}
