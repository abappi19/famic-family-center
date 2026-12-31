import { Value } from '@sinclair/typebox/value';
import { t } from 'elysia/type-system';
import { ValidationError } from 'elysia/error';

import {
  acceptPolicyBody,
  backupKeyBody,
  changePasswordBody,
  deleteAccountBody,
  googleLinkBody,
  phoneBody,
  updateProfileBody,
} from '@famic/center/schemas/me.schema';
import { deleteOwnAccount, exportAccount } from '@famic/center/services/account.service';
import { removeAvatar, setAvatar } from '@famic/center/services/avatar.service';
import { readBackupKey, storeBackupKey } from '@famic/center/services/backup-key.service';
import { findDevice, toPublicDevice } from '@famic/center/services/device.service';
import { requireDevice } from '@famic/center/services/own-device.service';
import { changePassword } from '@famic/center/services/password-change.service';
import { clearPhone, verifyPhone } from '@famic/center/services/phone.service';
import { acceptPolicy, updateProfile } from '@famic/center/services/profile.service';
import { linkGoogle } from '@famic/center/services/sign-in.service';
import { toPublicUser } from '@famic/center/utils/public-user.util';

import { route } from '../_shared/handler';
import { serve } from '../_shared/runtime';

/** The Elysia route's `t.Object({ photo: t.File({ maxSize: '10m' }) })`, for the same 400 body. */
const avatarBody = t.Object({ photo: t.File({ maxSize: '10m' }) });

/** The handler leaves multipart alone, so the photo is read and checked here. */
async function readPhoto(request: Request) {
  // Not multipart: the check below answers with the missing-photo 400.
  const form = await request.formData().catch(() => null);
  const body = { photo: form?.get('photo') ?? undefined };
  if (!Value.Check(avatarBody, body)) throw new ValidationError('body', avatarBody, body);
  return new Uint8Array(await (body.photo as File).arrayBuffer());
}

serve([
  route({
    method: 'GET',
    path: '/me',
    auth: true,
    handle: async ({ auth }) => {
      const device = auth.deviceId ? await findDevice(auth.deviceId) : null;
      return { user: auth.user, device: device && toPublicDevice(device) };
    },
  }),
  route({
    method: 'PATCH',
    path: '/me',
    auth: true,
    body: updateProfileBody,
    handle: async ({ auth, body }) => ({ user: await updateProfile(auth.user.id, body) }),
  }),
  route({
    method: 'DELETE',
    path: '/me',
    auth: true,
    body: deleteAccountBody,
    handle: async ({ auth, body }) => {
      await deleteOwnAccount(auth.user.id, body.password);
      return { ok: true };
    },
  }),
  route({
    method: 'PUT',
    path: '/me/avatar',
    auth: true,
    handle: async ({ auth, request }) => ({
      user: toPublicUser(await setAvatar(auth.user.id, await readPhoto(request))),
    }),
  }),
  route({
    method: 'DELETE',
    path: '/me/avatar',
    auth: true,
    handle: async ({ auth }) => ({ user: toPublicUser(await removeAvatar(auth.user.id)) }),
  }),
  route({
    method: 'GET',
    path: '/me/backup-key',
    auth: true,
    handle: async ({ auth }) => {
      requireDevice(auth.deviceId);
      return { key: await readBackupKey(auth.user.id) };
    },
  }),
  route({
    method: 'PUT',
    path: '/me/backup-key',
    auth: true,
    body: backupKeyBody,
    handle: async ({ auth, body }) => {
      requireDevice(auth.deviceId);
      return { key: await storeBackupKey(auth.user.id, body.key) };
    },
  }),
  route({
    method: 'GET',
    path: '/me/export',
    auth: true,
    handle: ({ auth }) => {
      requireDevice(auth.deviceId);
      return exportAccount(auth.user.id);
    },
  }),
  route({
    method: 'PUT',
    path: '/me/password',
    auth: true,
    body: changePasswordBody,
    handle: async ({ auth, body }) => {
      await changePassword(
        { userId: auth.user.id, sessionId: auth.sessionId, deviceId: auth.deviceId },
        body,
      );
      return { ok: true };
    },
  }),
  route({
    method: 'PUT',
    path: '/me/google',
    auth: true,
    body: googleLinkBody,
    handle: ({ auth, body }) => linkGoogle(auth.user.id, body.idToken),
  }),
  route({
    method: 'PUT',
    path: '/me/phone',
    auth: true,
    body: phoneBody,
    handle: ({ auth, body }) => verifyPhone(auth.user.id, body.idToken),
  }),
  route({
    method: 'DELETE',
    path: '/me/phone',
    auth: true,
    handle: async ({ auth }) => {
      await clearPhone(auth.user.id);
      return { ok: true };
    },
  }),
  route({
    method: 'POST',
    path: '/me/policy',
    auth: true,
    body: acceptPolicyBody,
    handle: async ({ auth, body }) => ({
      user: await acceptPolicy(auth.user, body.version, body.forUserId),
    }),
  }),
]);
