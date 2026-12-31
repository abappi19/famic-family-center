import { lt, sql } from 'drizzle-orm';

import { db } from '../../db/client';
import { rateLimits } from '../../db/schema';
import type { KvDriver } from '../drivers.type';

/** Counters in the `rate_limits` table, so every worker of a center sees the same count. */
export const postgresKv: KvDriver = {
  async hit(key, windowMs, now) {
    const at = new Date(now);
    // An ISO string, not a Date: a raw `sql` parameter skips the column's encoder.
    const fresh = sql`${rateLimits.resetAt} <= ${at.toISOString()}::timestamptz`;
    const [row] = await db
      .insert(rateLimits)
      .values({ key, count: 1, resetAt: new Date(now + windowMs) })
      .onConflictDoUpdate({
        target: rateLimits.key,
        set: {
          count: sql`case when ${fresh} then 1 else ${rateLimits.count} + 1 end`,
          resetAt: sql`case when ${fresh} then excluded.reset_at else ${rateLimits.resetAt} end`,
        },
      })
      .returning();
    // Now and then, forget windows that ended, so the table stays the size of current traffic.
    if (Math.random() < 0.01) await db.delete(rateLimits).where(lt(rateLimits.resetAt, at));
    return { count: row!.count, resetAt: row!.resetAt.getTime() };
  },
};
