import {
  assertNoOtherFamily,
  joinActive,
  requestToJoin,
} from '@famic/center/services/family.service';
import { announceMemberEvent } from '@famic/center/services/family-events.service';
import { previewInvite } from '@famic/center/services/invite-preview.service';
import {
  assertInviteEmail,
  consumeInvite,
  findLiveInvite,
  redeemClaim,
} from '@famic/center/services/invite.service';
import {
  previewOwnerInvite,
  redeemOwnerInvite,
} from '@famic/center/services/admin/redeem-owner-invite.service';

import { route } from '../_shared/handler';
import { waitUntil } from '../_shared/runtime';

export const routes = [
  // Open to anyone holding the link, so the join page can name the family before sign-up.
  route({
    method: 'GET',
    path: '/invites/:code',
    handle: async ({ params }) => {
      const code = params.code!;
      const reserved = await previewOwnerInvite(code);
      if (reserved) return reserved;
      return previewInvite(code);
    },
  }),
  route({
    method: 'POST',
    path: '/invites/:code',
    auth: true,
    handle: async ({ auth, params }) => {
      const code = params.code!;
      // The center's reserved family code (admin API): creates the one family, or joins it.
      const owner = await redeemOwnerInvite(code, auth.user.id);
      if (owner) {
        if (owner.status === 'pending')
          waitUntil(announceMemberEvent(owner.familyId, 'requested', auth.user.id, auth.user.id));
        return owner;
      }
      // Checked before the invite is used up, so someone already in a family, or with another
      // Google account than a locked invite names, doesn't burn it.
      const live = await findLiveInvite(code);
      const claimed = await redeemClaim(live, auth.user.id);
      if (claimed) return claimed;
      assertInviteEmail(live, auth.user.email);
      await assertNoOtherFamily(auth.user.id, live.familyId);
      const invite = await consumeInvite(code);
      if (invite.email) {
        await joinActive(invite.familyId, auth.user.id);
        waitUntil(announceMemberEvent(invite.familyId, 'joined', auth.user.id, auth.user.id));
        return { familyId: invite.familyId, status: 'active' };
      }
      await requestToJoin(invite.familyId, auth.user.id);
      waitUntil(announceMemberEvent(invite.familyId, 'requested', auth.user.id, auth.user.id));
      return { familyId: invite.familyId, status: 'pending' };
    },
  }),
];
