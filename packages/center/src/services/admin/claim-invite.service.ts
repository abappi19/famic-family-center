import { joinUrl } from '@famic/shared';
import { and, eq, isNull, ne } from 'drizzle-orm';

import { db } from '../../db/client';
import { familyMembers, users } from '../../db/schema';
import { status } from '../../utils/http-error.util';
import { centerFamily } from '../family.service';
import { createInvite } from '../invite.service';
import { verifySetupToken } from './operator.service';

/** Active members of the center's family with no Google account, so no way to sign in. Children never sign in with Google. */
function unlinkedMembers(familyId: string) {
  return db
    .select({ id: users.id, fullName: users.fullName, role: familyMembers.role })
    .from(familyMembers)
    .innerJoin(users, eq(users.id, familyMembers.userId))
    .where(
      and(
        eq(familyMembers.familyId, familyId),
        eq(familyMembers.status, 'active'),
        ne(familyMembers.role, 'child'),
        isNull(users.googleSub),
      ),
    )
    .orderBy(users.fullName);
}

/**
 * `POST /admin/api/v1/claims`, the deploy CLI's call with the setup token: lists the members who
 * can't sign in, and with `userId` makes a claim code for one of them, a join link that gives that
 * member the first Google account signing in with it.
 */
export async function claimInvite(body: { setupToken: string; userId?: string }, apiUrl: string) {
  verifySetupToken(body.setupToken);
  const family = await centerFamily();
  const members = family ? await unlinkedMembers(family.id) : [];
  if (!body.userId) return { members };
  if (!family || !members.some((m) => m.id === body.userId))
    throw status(404, { error: 'No member here by that id is missing a Google account' });
  // Made by the member themselves, so the join page names no one else as the inviter.
  const invite = await createInvite(family.id, body.userId, undefined, body.userId);
  return {
    members,
    invite: {
      code: invite.code,
      link: joinUrl(apiUrl, invite.code),
      expiresAt: invite.expiresAt.getTime(),
    },
  };
}
