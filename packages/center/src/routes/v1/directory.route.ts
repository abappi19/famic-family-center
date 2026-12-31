import { Elysia } from 'elysia';

import { authMiddleware } from '../../middlewares/auth.middleware';
import { directoryOf } from '../../services/family-directory.service';

/** `GET /families`, `/families/:id` and `/families/:id/devices` in one request. */
export const directoryRoute = new Elysia({ prefix: '/directory' })
  .use(authMiddleware)
  .get('/', ({ user }) => directoryOf(user.id));
