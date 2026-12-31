import { Elysia, status } from 'elysia';

import { authMiddleware } from '../../../../middlewares/auth.middleware';
import { endCenterAccess, recordAccessNotice } from '../../../../services/member-access.service';
import { announceMemberEvent } from '../../../../services/family-events.service';
import { requireMember } from '../../../../services/family-access.service';
import { approveMember, removeMember, setRole } from '../../../../services/family.service';
import { ageBandOf } from '../../../../services/birthdate.service';
import { updateMemberBody } from '../../../../schemas/family.schema';

export const memberRoute = new Elysia({ prefix: '/:userId' })
  .use(authMiddleware)
  .patch(
    '/',
    async ({ user, params, body }) => {
      const { id, userId } = params as { id: string; userId: string };
      await requireMember(id, user.id, 'admin');
      if (body.status) {
        await approveMember(id, userId);
        void announceMemberEvent(id, 'approved', user.id, userId);
      }
      if (body.role) await setRole(id, userId, body.role, user.id);
      return { ok: true };
    },
    { body: updateMemberBody },
  )
  /** An admin removes somebody or declines a request, or anybody leaves by removing themselves. */
  .delete('/', async ({ user, params }) => {
    const { id, userId } = params as { id: string; userId: string };
    await requireMember(id, user.id, userId === user.id ? undefined : 'admin', userId === user.id);
    // Leaving would end a parent's view; a child under 13 is removed by an admin instead.
    if (userId === user.id && (await ageBandOf(userId)) === 'under13') {
      throw status(403, { error: 'Ask a parent to remove you' });
    }
    const was = await removeMember(id, userId);
    const event = userId === user.id ? 'left' : was === 'pending' ? 'declined' : 'removed';
    // Withdrawing a request is not "left the family": nobody was told they were in.
    if (was && !(was === 'pending' && userId === user.id))
      await announceMemberEvent(id, event, user.id, userId);
    // After the notice, which needs the devices. A declined request never had access to end.
    if (was === 'active')
      await endCenterAccess(userId, userId === user.id ? 'left' : 'removed', id);
    // A refusal is told to the requester, who can read it in `GET /me`.
    if (was === 'pending' && userId !== user.id) await recordAccessNotice(userId, 'rejected', id);
    return { ok: true };
  });
