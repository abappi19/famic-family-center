import { sql } from 'drizzle-orm';

import { db } from '../../db/client';
import { rateLimits } from '../../db/schema';
import type { KvDriver } from '../drivers.type';

/**
 * Counters in the `rate_limits` table, so every worker of a center sees the same count. A batch is
 * one upsert: atomic per row, and the keys go in sorted so two batches sharing keys lock them in
 * the same order and can't deadlock. Ended windows are deleted by the cron cleanup
 * (`famic_cleanup`).
 */
export const postgresKv: KvDriver = {
  async hit(hits, now) {
    if (!hits.length) return [];
    const at = new Date(now).toISOString();
    const sorted = [...hits].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    // An ISO string, not a Date: a raw `sql` parameter skips the column's encoder.
    const ended = sql`${rateLimits.resetAt} <= ${at}::timestamptz`;
    const rows = await db
      .insert(rateLimits)
      .values(
        sorted.map(({ key, windowMs, by }) => ({
          key,
          count: by,
          resetAt: new Date(now + windowMs),
        })),
      )
      .onConflictDoUpdate({
        target: rateLimits.key,
        set: {
          count: sql`case when ${ended} then excluded.count else ${rateLimits.count} + excluded.count end`,
          resetAt: sql`case when ${ended} then excluded.reset_at else ${rateLimits.resetAt} end`,
        },
      })
      .returning();
    const byKey = new Map(rows.map((row) => [row.key, row]));
    return hits.map(({ key }) => {
      const row = byKey.get(key)!;
      return { count: row.count, resetAt: row.resetAt.getTime() };
    });
  },
};
