import {
  assertNoOtherFamily,
  getFamily,
  memberCount,
  requestToJoin,
} from '@famic/center/services/family.service';
import { announceMemberEvent } from '@famic/center/services/family-events.service';
import { consumeInvite, findLiveInvite } from '@famic/center/services/invite.service';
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
      const invite = await findLiveInvite(code);
      const family = await getFamily(invite.familyId);
      return {
        family: { id: family.id, name: family.name, memberCount: await memberCount(family.id) },
        expiresAt: invite.expiresAt,
      };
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
      // Checked before the invite is used up, so someone already in a family doesn't burn it.
      await assertNoOtherFamily(auth.user.id, (await findLiveInvite(code)).familyId);
      const invite = await consumeInvite(code);
      await requestToJoin(invite.familyId, auth.user.id);
      waitUntil(announceMemberEvent(invite.familyId, 'requested', auth.user.id, auth.user.id));
      return { familyId: invite.familyId, status: 'pending' };
    },
  }),
];
