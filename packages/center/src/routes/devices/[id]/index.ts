import { Elysia } from 'elysia';

import { authMiddleware, requireDevice } from '../../../middlewares/auth.middleware';
import { removeDevice } from '../../../services/device-registration.service';
import { detailsRoute } from './details.route';
import { nameRoute } from './name.route';
import { prekeysRoute } from './prekeys.route';
import { pushTokenRoute } from './push-token.route';
import { signedPrekeyRoute } from './signed-prekey.route';

export const deviceIdRoute = new Elysia({ prefix: '/:id' })
  .use(authMiddleware)
  .delete('/', async ({ user, deviceId, params }) => {
    // A session that has not registered a device yet (a fresh link) can't remove the real ones.
    requireDevice(deviceId);
    await removeDevice(user.id, params.id);
    return { ok: true };
  })
  .use(detailsRoute)
  .use(nameRoute)
  .use(prekeysRoute)
  .use(pushTokenRoute)
  .use(signedPrekeyRoute);
