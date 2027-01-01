import { Elysia } from 'elysia';

import { authMiddleware } from '../../middlewares/auth.middleware';
import { assertNoOtherFamily, joinActive, requestToJoin } from '../../services/family.service';
import { assertFamilyHasRoom } from '../../services/family-capacity.service';
import { announceMemberEvent } from '../../services/family-events.service';
import { previewInvite } from '../../services/invite-preview.service';
import {
  assertInviteEmail,
  consumeInvite,
  findLiveInvite,
  redeemClaim,
} from '../../services/invite.service';
import {
  previewOwnerInvite,
  redeemOwnerInvite,
} from '../../services/admin/redeem-owner-invite.service';

/** Open to anyone holding the link, so the join page can name the family before sign-up. */
const preview = new Elysia().get('/', async ({ params }) => {
  const { code } = params as { code: string };
  const reserved = await previewOwnerInvite(code);
  if (reserved) return reserved;
  return previewInvite(code);
});

const accept = new Elysia().use(authMiddleware).post('/', async ({ user, params }) => {
  const { code } = params as { code: string };
  // The center's reserved family code (admin API): creates the one family, or joins it.
  const owner = await redeemOwnerInvite(code, user.id);
  if (owner) {
    if (owner.status === 'pending')
      void announceMemberEvent(owner.familyId, 'requested', user.id, user.id);
    return owner;
  }
  // Checked before the invite is used up, so someone already in a family, or with another Google
  // account than a locked invite names, doesn't burn it.
  const live = await findLiveInvite(code);
  const claimed = await redeemClaim(live, user.id);
  if (claimed) return claimed;
  assertInviteEmail(live, user.email);
  await assertNoOtherFamily(user.id, live.familyId);
  await assertFamilyHasRoom(live.familyId);
  const invite = await consumeInvite(code);
  if (invite.email) {
    await joinActive(invite.familyId, user.id);
    void announceMemberEvent(invite.familyId, 'joined', user.id, user.id);
    return { familyId: invite.familyId, status: 'active' };
  }
  await requestToJoin(invite.familyId, user.id);
  void announceMemberEvent(invite.familyId, 'requested', user.id, user.id);
  return { familyId: invite.familyId, status: 'pending' };
});

export const inviteCodeRoute = new Elysia({ prefix: '/:code' }).use(preview).use(accept);
