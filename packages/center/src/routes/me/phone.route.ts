import { Elysia } from 'elysia';

import { authMiddleware } from '../../middlewares/auth.middleware';
import { clearPhone, verifyPhone } from '../../services/phone.service';
import { phoneBody } from '../../schemas/me.schema';

export const phoneRoute = new Elysia({ prefix: '/phone' })
  .use(authMiddleware)
  .put(
    '/',
    async ({ user, body }) => {
      return verifyPhone(user.id, body.idToken);
    },
    { body: phoneBody },
  )
  .delete('/', async ({ user }) => {
    await clearPhone(user.id);
    return { ok: true };
  });
