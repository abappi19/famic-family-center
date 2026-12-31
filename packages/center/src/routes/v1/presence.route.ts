import { Elysia } from 'elysia';

import { authMiddleware } from '../../middlewares/auth.middleware';
import { notePresenceState } from '../../services/presence.service';
import { presenceBody } from '../../schemas/v1.schema';

/** The app tells the center it went to the background, or that its person stopped sharing. */
export const presenceRoute = new Elysia({ prefix: '/presence' }).use(authMiddleware).post(
  '/',
  async ({ user, body }) => {
    await notePresenceState(user.id, body);
    return { ok: true };
  },
  { body: presenceBody },
);
