import { Elysia } from 'elysia';

import { authMiddleware } from '../../../middlewares/auth.middleware';
import { prekeysBody } from '../../../schemas/device.schema';
import { addPrekeys, countPrekeys } from '../../../services/device-keys.service';
import { requireOwnDevice } from '../../../services/own-device.service';

export const prekeysRoute = new Elysia({ prefix: '/prekeys' })
  .use(authMiddleware)
  .get('/', async ({ params, deviceId }) => {
    const id = requireOwnDevice((params as { id: string }).id, deviceId);
    return { count: await countPrekeys(id) };
  })
  .post(
    '/',
    async ({ params, deviceId, body }) => {
      const id = requireOwnDevice((params as { id: string }).id, deviceId);
      return { count: await addPrekeys(id, body.prekeys) };
    },
    { body: prekeysBody },
  );
