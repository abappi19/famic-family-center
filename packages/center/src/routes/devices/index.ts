import { Elysia } from 'elysia';

import { authMiddleware } from '../../middlewares/auth.middleware';
import { listDevices, registerDevice } from '../../services/device-registration.service';
import { deviceIdRoute } from './[id]';
import { registerDeviceBody } from '../../schemas/device.schema';

export const deviceRoutes = new Elysia({ prefix: '/devices' })
  .use(authMiddleware)
  .get('/', async ({ user }) => ({ devices: await listDevices(user.id) }))
  .post(
    '/',
    async ({ user, sessionId, deviceId, body }) => ({
      device: await registerDevice({ userId: user.id, sessionId, deviceId }, body),
    }),
    { body: registerDeviceBody },
  )
  .use(deviceIdRoute);
