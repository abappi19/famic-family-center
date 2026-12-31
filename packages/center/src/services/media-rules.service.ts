import { type MediaRules, mediaKindOfHint, isMediaAllowed, mediaOffMessage } from '@famic/crypto';
import { and, eq } from 'drizzle-orm';

import { db } from '../db/client';
import { families, familyMembers } from '../db/schema';

/** The rules of the family this person is active in; nothing for someone in no family. */
export async function mediaRulesOf(userId: string): Promise<MediaRules> {
  const [row] = await db
    .select({ rules: families.mediaRules })
    .from(familyMembers)
    .innerJoin(families, eq(families.id, familyMembers.familyId))
    .where(and(eq(familyMembers.userId, userId), eq(familyMembers.status, 'active')))
    .limit(1);
  return row?.rules ?? {};
}

/**
 * Why a batch with this push hint is refused, or null. The content is end to end encrypted, so the
 * declared kind is all the server can go on; a client that lies about it is caught on the
 * receiving phone instead.
 */
export async function refusedHint(userId: string, hint: string | undefined) {
  const kind = mediaKindOfHint(hint);
  if (!kind) return null;
  return isMediaAllowed(await mediaRulesOf(userId), kind) ? null : mediaOffMessage(kind);
}
