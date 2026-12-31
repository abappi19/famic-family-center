import { Elysia } from 'elysia';

import { authMiddleware, requireDevice } from '../../middlewares/auth.middleware';
import { readBackupKey, storeBackupKey } from '../../services/backup-key.service';
import { backupKeyBody } from '../../schemas/me.schema';

/**
 * The account's backup key. The phone makes it on the first backup and stores it here; a new phone
 * signed in to the same account reads it to open the backup in Drive.
 */
export const backupKeyRoute = new Elysia({ prefix: '/backup-key' })
  .use(authMiddleware)
  .get('/', async ({ user, deviceId }) => {
    // Not from a session still linking: it has proved nothing yet but a scanned code.
    requireDevice(deviceId);
    return { key: await readBackupKey(user.id) };
  })
  .put(
    '/',
    async ({ user, deviceId, body }) => {
      requireDevice(deviceId);
      return { key: await storeBackupKey(user.id, body.key) };
    },
    // 32 bytes in base64 is 44 characters.
    { body: backupKeyBody },
  );
