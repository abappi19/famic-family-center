import { Elysia } from 'elysia';

import { authMiddleware, requireDevice } from '../../middlewares/auth.middleware';
import { pendingCount } from '../../services/envelope.service';

/** How many messages wait for this device: a badge for a center the app isn't looking at. */
export const countRoute = new Elysia({ prefix: '/count' })
  .use(authMiddleware)
  .get('/', async ({ deviceId }) => ({ count: await pendingCount(requireDevice(deviceId)) }));
