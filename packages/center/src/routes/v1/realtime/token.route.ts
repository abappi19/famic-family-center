import { Elysia } from 'elysia';

import { authMiddleware, requireDevice } from '../../../middlewares/auth.middleware';
import { mintRealtimeToken } from '../../../services/realtime-token.service';

/** A 15-minute realtime token for this device; the app refreshes it before it runs out. */
export const tokenRoute = new Elysia({ prefix: '/token' })
  .use(authMiddleware)
  .post('/', ({ user, deviceId }) => mintRealtimeToken(user.id, requireDevice(deviceId)));
