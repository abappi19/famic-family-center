import { Elysia } from 'elysia';

import { authMiddleware } from '../../middlewares/auth.middleware';
import { changePassword } from '../../services/password-change.service';
import { changePasswordBody } from '../../schemas/me.schema';

export const passwordRoute = new Elysia({ prefix: '/password' }).use(authMiddleware).put(
  '/',
  async ({ user, sessionId, deviceId, body }) => {
    // Each try runs scrypt, so guessing the current password is slowed as at sign-in.
    await changePassword({ userId: user.id, sessionId, deviceId }, body);
    return { ok: true };
  },
  { body: changePasswordBody },
);
