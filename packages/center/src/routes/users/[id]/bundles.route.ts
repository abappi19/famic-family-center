import { Elysia } from 'elysia';

import { authMiddleware, requireDevice } from '../../../middlewares/auth.middleware';
import { takeBundles } from '../../../services/bundle.service';
import { requireSharedFamily } from '../../../services/family-access.service';
import { bundlesQuery } from '../../../schemas/user.schema';

export const bundlesRoute = new Elysia({ prefix: '/bundles' }).use(authMiddleware).get(
  '/',
  async ({ user, deviceId, params, query }) => {
    const { id } = params as { id: string };
    // A session still linking (no device yet) has nothing to start a session from.
    requireDevice(deviceId);
    // Each call spends the target's one-time prekeys, so it is limited per caller.
    await requireSharedFamily(user.id, id);
    return {
      bundles: await takeBundles(id, { deviceId: query.deviceId, exceptDeviceId: deviceId }),
    };
  },
  { query: bundlesQuery },
);
