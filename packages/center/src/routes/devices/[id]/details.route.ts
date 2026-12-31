import { Elysia } from 'elysia';

import { authMiddleware } from '../../../middlewares/auth.middleware';
import { setDeviceDetails } from '../../../services/device-registration.service';
import { requireOwnDevice } from '../../../services/own-device.service';
import { deviceDetailsBody } from '../../../schemas/device.schema';

export const detailsRoute = new Elysia({ prefix: '/details' }).use(authMiddleware).put(
  '/',
  async ({ params, deviceId, body }) => {
    await setDeviceDetails(requireOwnDevice((params as { id: string }).id, deviceId), body);
    return { ok: true };
  },
  { body: deviceDetailsBody },
);
