import { Elysia, status } from 'elysia';

import { authMiddleware } from '../../../middlewares/auth.middleware';
import { requireMember } from '../../../services/family-access.service';
import { getFamily, transferOwnership } from '../../../services/family.service';
import { transferOwnerBody } from '../../../schemas/family.schema';

export const ownerRoute = new Elysia({ prefix: '/owner' }).use(authMiddleware).put(
  '/',
  async ({ user, params, body }) => {
    const { id } = params as { id: string };
    await requireMember(id, user.id);
    if ((await getFamily(id)).createdBy !== user.id) {
      throw status(403, { error: 'Only the owner can hand the family over' });
    }
    await transferOwnership(id, body.userId);
    return { ok: true };
  },
  { body: transferOwnerBody },
);
