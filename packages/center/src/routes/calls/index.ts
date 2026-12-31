import { Elysia } from 'elysia';

import { authMiddleware } from '../../middlewares/auth.middleware';
import { iceServersFor } from '../../services/ice-servers.service';

/** STUN, plus a short-lived TURN login when the center runs coturn beside it. */
export const callRoutes = new Elysia({ prefix: '/calls' })
  .use(authMiddleware)
  .get('/ice-servers', ({ user, set }) => {
    (set.headers ??= {})['cache-control'] = 'no-store';
    return iceServersFor(user.id);
  });
