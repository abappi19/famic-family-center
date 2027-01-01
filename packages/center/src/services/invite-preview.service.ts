import { eq } from 'drizzle-orm';

import { db } from '../db/client';
import { users } from '../db/schema';
import { getFamily, memberCount } from './family.service';
import { findLiveInvite } from './invite.service';

/**
 * What the join page shows for a live invite, open to anyone holding the link: the family, who
 * invited, when it ends. Never the address a locked invite names, only that it is locked. A
 * claim code names the member it signs in instead of an inviter.
 */
export async function previewInvite(code: string) {
  const invite = await findLiveInvite(code);
  const family = await getFamily(invite.familyId);
  const [inviter] = await db
    .select({ fullName: users.fullName, avatar: users.avatar, avatarHash: users.avatarHash })
    .from(users)
    .where(eq(users.id, invite.createdBy));
  return {
    status: 'valid',
    family: { id: family.id, name: family.name, memberCount: await memberCount(family.id) },
    // A claim code is made for (and by) its member: it names who signs in, not an inviter.
    ...(invite.userId ? { claim: { fullName: inviter!.fullName } } : { inviter }),
    expiresAt: invite.expiresAt,
    ...(invite.email ? { emailLocked: true } : {}),
  };
}
