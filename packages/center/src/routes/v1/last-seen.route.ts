import { Elysia } from 'elysia';

import { authMiddleware } from '../../middlewares/auth.middleware';
import { lastSeenOf } from '../../services/presence.service';
import { lastSeenQuery } from '../../schemas/v1.schema';

/** When each asked family member was last seen: epoch ms, or null. `?userIds=a,b`, at most 50. */
export const lastSeenRoute = new Elysia({ prefix: '/last-seen' })
  .use(authMiddleware)
  .get('/', ({ user, query }) => lastSeenOf(user.id, query.userIds.split(',')), {
    query: lastSeenQuery,
  });
