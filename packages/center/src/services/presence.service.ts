import type { LastSeenResponse, PresenceRequest } from '@famic/shared';
import { eq, inArray } from 'drizzle-orm';

import { db } from '../db/client';
import { lastSeen } from '../db/schema';
import { familyPeersOf } from './family-access.service';

/**
 * The app went to the background (`away`, the clock starts now) or its person turned sharing off
 * (`hidden`, which also forgets their time). "Online" itself comes from realtime presence.
 */
export async function notePresenceState(
  userId: string,
  { state }: PresenceRequest,
  now = Date.now(),
) {
  const row =
    state === 'away' ? { seenAt: new Date(now), hidden: false } : { seenAt: null, hidden: true };
  await db
    .insert(lastSeen)
    .values({ userId, ...row })
    .onConflictDoUpdate({ target: lastSeen.userId, set: row });
}

/**
 * The same rules as the socket's `lastSeenFor`: only family members are answered, with null for
 * anyone who hides or was never seen, and an asker who hides gets nothing.
 */
export async function lastSeenOf(askerId: string, userIds: string[]): Promise<LastSeenResponse> {
  const [asker] = await db.select().from(lastSeen).where(eq(lastSeen.userId, askerId));
  if (asker?.hidden) return {};
  const peers = new Set((await familyPeersOf(askerId)).map((peer) => peer.userId));
  const asked = userIds.filter((id) => peers.has(id));
  if (!asked.length) return {};
  const rows = await db.select().from(lastSeen).where(inArray(lastSeen.userId, asked));
  const seen: LastSeenResponse = Object.fromEntries(asked.map((id) => [id, null]));
  for (const row of rows) if (!row.hidden && row.seenAt) seen[row.userId] = row.seenAt.getTime();
  return seen;
}
