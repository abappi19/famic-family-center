import { Elysia } from 'elysia';

import { authMiddleware } from '../../middlewares/auth.middleware';
import { acceptPolicy } from '../../services/profile.service';
import { acceptPolicyBody } from '../../schemas/me.schema';

export const policyRoute = new Elysia({ prefix: '/policy' })
  .use(authMiddleware)
  .post(
    '/',
    async ({ user, body }) => ({ user: await acceptPolicy(user, body.version, body.forUserId) }),
    { body: acceptPolicyBody },
  );
