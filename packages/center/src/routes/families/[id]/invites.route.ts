import { Elysia } from 'elysia';

import { authMiddleware } from '../../../middlewares/auth.middleware';
import { requireMember } from '../../../services/family-access.service';
import { createInviteBody } from '../../../schemas/family.schema';
import { createInvite, listInvites, revokeInvite } from '../../../services/invite.service';

export const invitesRoute = new Elysia({ prefix: '/invites' })
  .use(authMiddleware)
  .get('/', async ({ user, params }) => {
    const { id } = params as { id: string };
    await requireMember(id, user.id, 'admin');
    return { invites: await listInvites(id) };
  })
  .post(
    '/',
    async ({ user, params, body }) => {
      const { id } = params as { id: string };
      await requireMember(id, user.id, 'admin');
      return { invite: await createInvite(id, user.id, body?.email) };
    },
    { body: createInviteBody },
  )
  .delete('/:code', async ({ user, params }) => {
    const { id, code } = params as { id: string; code: string };
    await requireMember(id, user.id, 'admin');
    await revokeInvite(id, code);
    return { ok: true };
  });
