import { and, isNull, lt } from 'drizzle-orm';

import { db } from '../db/client';
import { accessNotices, familyInvites, lastSeen, linkRequests, sessions } from '../db/schema';

const MINUTE = 60_000;

/**
 * `famic.purge()` for a center without pg_cron (the lite center runs it hourly): sign-ins that never
 * registered a device, expired invites and link requests, last-seen times and access notices over 30 days old. The
 * Supabase host keeps its SQL copy, which also clears `rate_limits` and `realtime.messages`.
 */
export async function runPurge(now = Date.now()) {
  try {
    await db
      .delete(sessions)
      .where(and(isNull(sessions.deviceId), lt(sessions.createdAt, new Date(now - 10 * MINUTE))));
    await db.delete(familyInvites).where(lt(familyInvites.expiresAt, new Date(now)));
    await db
      .delete(accessNotices)
      .where(lt(accessNotices.createdAt, new Date(now - 30 * 24 * 60 * MINUTE)));
    await db.delete(linkRequests).where(lt(linkRequests.expiresAt, new Date(now)));
    await db.delete(lastSeen).where(lt(lastSeen.seenAt, new Date(now - 30 * 24 * 60 * MINUTE)));
  } catch (error) {
    // The code only: a database error's message carries the query's parameters.
    console.error('Purge failed', (error as { code?: string }).code ?? 'unknown');
  }
}
