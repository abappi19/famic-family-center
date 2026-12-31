import { Elysia } from 'elysia';

import { authMiddleware } from '../../../../middlewares/auth.middleware';
import { requireMember } from '../../../../services/family-access.service';
import { listMembers } from '../../../../services/family.service';
import { memberRoute } from './[userId].route';

export const membersRoute = new Elysia({ prefix: '/members' })
  .use(authMiddleware)
  .get('/', async ({ user, params }) => {
    const { id } = params as { id: string };
    await requireMember(id, user.id);
    return { members: await listMembers(id) };
  })
  .use(memberRoute);
