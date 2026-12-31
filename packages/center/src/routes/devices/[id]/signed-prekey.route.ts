import { Elysia } from 'elysia';

import { authMiddleware } from '../../../middlewares/auth.middleware';
import { signedPrekeyBody } from '../../../schemas/device.schema';
import { rotateSignedPrekey } from '../../../services/device-keys.service';
import { requireOwnDevice } from '../../../services/own-device.service';

export const signedPrekeyRoute = new Elysia({ prefix: '/signed-prekey' }).use(authMiddleware).put(
  '/',
  async ({ params, deviceId, body }) => {
    await rotateSignedPrekey(requireOwnDevice((params as { id: string }).id, deviceId), body);
    return { ok: true };
  },
  { body: signedPrekeyBody },
);
