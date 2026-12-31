import { Elysia } from 'elysia';

import { authMiddleware } from '../../middlewares/auth.middleware';
import { membershipOf } from '../../services/member-access.service';
import { deleteOwnAccount } from '../../services/account.service';
import { findDevice, toPublicDevice } from '../../services/device.service';
import { updateProfile } from '../../services/profile.service';
import { avatarRoute } from './avatar.route';
import { backupKeyRoute } from './backup-key.route';
import { exportRoute } from './export.route';
import { policyRoute } from './policy.route';
import { linkGoogle } from '../../services/sign-in.service';
import { deleteAccountBody, googleLinkBody, updateProfileBody } from '../../schemas/me.schema';

export const meRoute = new Elysia({ prefix: '/me' })
  .use(authMiddleware)
  .get('/', async ({ user, deviceId }) => {
    const device = deviceId ? await findDevice(deviceId) : null;
    return {
      user,
      device: device && toPublicDevice(device),
      membership: await membershipOf(user.id),
    };
  })
  .patch('/', async ({ user, body }) => ({ user: await updateProfile(user.id, body) }), {
    body: updateProfileBody,
  })
  /** A fresh Google token, so a stolen unlocked phone can't delete in one tap. */
  .delete(
    '/',
    async ({ user, body }) => {
      await deleteOwnAccount(user.id, body);
      return { ok: true };
    },
    { body: deleteAccountBody },
  )
  /** Links Google to this account; a fresh Google ID token with this center's nonce. */
  .put('/google', ({ user, body }) => linkGoogle(user.id, body.idToken), { body: googleLinkBody })
  .use(avatarRoute)
  .use(backupKeyRoute)
  .use(exportRoute)
  .use(policyRoute);
