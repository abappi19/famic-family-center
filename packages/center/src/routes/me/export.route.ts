import { Elysia } from 'elysia';

import { authMiddleware, requireDevice } from '../../middlewares/auth.middleware';
import { exportAccount } from '../../services/account.service';

export const exportRoute = new Elysia({ prefix: '/export' })
  .use(authMiddleware)
  .get('/', async ({ user, deviceId }) => {
    // Not from a session still linking: it has proved nothing yet but a scanned code.
    requireDevice(deviceId);
    // The whole account in one response; a handful an hour is plenty for a real backup.
    return exportAccount(user.id);
  });
