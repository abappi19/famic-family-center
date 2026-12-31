import { Elysia } from 'elysia';

import { authMiddleware, requireDevice } from '../../../middlewares/auth.middleware';
import { deviceNameBody } from '../../../schemas/device.schema';
import { renameDevice } from '../../../services/device-registration.service';

export const nameRoute = new Elysia({ prefix: '/name' }).use(authMiddleware).put(
  '/',
  async ({ params, user, deviceId, body }) => {
    requireDevice(deviceId);
    await renameDevice(user.id, (params as { id: string }).id, body.name);
    return { ok: true };
  },
  { body: deviceNameBody },
);
