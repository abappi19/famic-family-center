import { Elysia } from 'elysia';

import { authMiddleware } from '../../middlewares/auth.middleware';
import { signOut } from '../../services/sign-in.service';

export const logoutRoute = new Elysia()
  .use(authMiddleware)
  .post('/logout', async ({ sessionId, deviceId }) => {
    await signOut(sessionId, deviceId);
    return { ok: true };
  });
