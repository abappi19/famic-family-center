import { Elysia } from 'elysia';

import { authMiddleware } from '../../middlewares/auth.middleware';
import { setBirthdate } from '../../services/birthdate.service';
import { birthdateBody } from '../../schemas/sharing.schema';

export const birthdateRoute = new Elysia({ prefix: '/birthdate' }).use(authMiddleware).put(
  '/',
  async ({ user, body }) => {
    await setBirthdate(user.id, body.userId ?? user.id, body.birthdate);
    return { ok: true };
  },
  { body: birthdateBody },
);
