import { Elysia } from 'elysia';

import { authMiddleware } from '../../middlewares/auth.middleware';
import { deleteOwnAccount } from '../../services/account.service';
import { findDevice, toPublicDevice } from '../../services/device.service';
import { updateProfile } from '../../services/profile.service';
import { avatarRoute } from './avatar.route';
import { backupKeyRoute } from './backup-key.route';
import { exportRoute } from './export.route';
import { passwordRoute } from './password.route';
import { policyRoute } from './policy.route';
import { phoneRoute } from './phone.route';
import { deleteAccountBody, updateProfileBody } from '../../schemas/me.schema';

export const meRoute = new Elysia({ prefix: '/me' })
  .use(authMiddleware)
  .get('/', async ({ user, deviceId }) => {
    const device = deviceId ? await findDevice(deviceId) : null;
    return { user, device: device && toPublicDevice(device) };
  })
  .patch('/', async ({ user, body }) => ({ user: await updateProfile(user.id, body) }), {
    body: updateProfileBody,
  })
  /** The password again, so a stolen unlocked phone cannot delete the account in one tap. */
  .delete(
    '/',
    async ({ user, body }) => {
      // Each try runs scrypt, so password guessing is slowed here as at sign-in.
      await deleteOwnAccount(user.id, body.password);
      return { ok: true };
    },
    { body: deleteAccountBody },
  )
  .use(avatarRoute)
  .use(backupKeyRoute)
  .use(exportRoute)
  .use(passwordRoute)
  .use(phoneRoute)
  .use(policyRoute);
