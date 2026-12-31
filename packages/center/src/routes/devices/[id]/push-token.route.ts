import { Elysia } from 'elysia';

import { authMiddleware } from '../../../middlewares/auth.middleware';
import { pushModeBody, pushTokenBody } from '../../../schemas/device.schema';
import { setPushMode, setPushToken } from '../../../services/device-keys.service';
import { requireOwnDevice } from '../../../services/own-device.service';

export const pushTokenRoute = new Elysia({ prefix: '/push-token' })
  .use(authMiddleware)
  .put(
    '/',
    async ({ params, deviceId, body }) => {
      const id = requireOwnDevice((params as { id: string }).id, deviceId);
      await setPushToken(id, body.pushToken, body.pushMode);
      return { ok: true };
    },
    { body: pushTokenBody },
  )
  .patch(
    '/',
    async ({ params, deviceId, body }) => {
      await setPushMode(requireOwnDevice((params as { id: string }).id, deviceId), body.pushMode);
      return { ok: true };
    },
    { body: pushModeBody },
  );
