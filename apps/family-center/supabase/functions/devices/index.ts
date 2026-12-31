import {
  deviceDetailsBody,
  deviceNameBody,
  prekeysBody,
  pushModeBody,
  pushTokenBody,
  registerDeviceBody,
  signedPrekeyBody,
} from '@famic/center/schemas/device.schema';
import {
  addPrekeys,
  countPrekeys,
  rotateSignedPrekey,
  setPushMode,
  setPushToken,
} from '@famic/center/services/device-keys.service';
import {
  listDevices,
  registerDevice,
  removeDevice,
  renameDevice,
  setDeviceDetails,
} from '@famic/center/services/device-registration.service';
import { requireDevice, requireOwnDevice } from '@famic/center/services/own-device.service';

import { route } from '../_shared/handler';
import { serve } from '../_shared/runtime';

serve([
  route({
    method: 'GET',
    path: '/devices',
    auth: true,
    handle: async ({ auth }) => ({ devices: await listDevices(auth.user.id) }),
  }),
  route({
    method: 'POST',
    path: '/devices',
    auth: true,
    body: registerDeviceBody,
    handle: async ({ auth, body }) => ({
      device: await registerDevice(
        { userId: auth.user.id, sessionId: auth.sessionId, deviceId: auth.deviceId },
        body,
      ),
    }),
  }),
  route({
    method: 'DELETE',
    path: '/devices/:id',
    auth: true,
    handle: async ({ auth, params }) => {
      // A session that has not registered a device yet (a fresh link) can't remove the real ones.
      requireDevice(auth.deviceId);
      await removeDevice(auth.user.id, params.id);
      return { ok: true };
    },
  }),
  route({
    method: 'PUT',
    path: '/devices/:id/details',
    auth: true,
    body: deviceDetailsBody,
    handle: async ({ auth, params, body }) => {
      await setDeviceDetails(requireOwnDevice(params.id, auth.deviceId), body);
      return { ok: true };
    },
  }),
  route({
    method: 'PUT',
    path: '/devices/:id/name',
    auth: true,
    body: deviceNameBody,
    handle: async ({ auth, params, body }) => {
      requireDevice(auth.deviceId);
      await renameDevice(auth.user.id, params.id, body.name);
      return { ok: true };
    },
  }),
  route({
    method: 'GET',
    path: '/devices/:id/prekeys',
    auth: true,
    handle: async ({ auth, params }) => ({
      count: await countPrekeys(requireOwnDevice(params.id, auth.deviceId)),
    }),
  }),
  route({
    method: 'POST',
    path: '/devices/:id/prekeys',
    auth: true,
    body: prekeysBody,
    handle: async ({ auth, params, body }) => ({
      count: await addPrekeys(requireOwnDevice(params.id, auth.deviceId), body.prekeys),
    }),
  }),
  route({
    method: 'PUT',
    path: '/devices/:id/push-token',
    auth: true,
    body: pushTokenBody,
    handle: async ({ auth, params, body }) => {
      await setPushToken(requireOwnDevice(params.id, auth.deviceId), body.pushToken, body.pushMode);
      return { ok: true };
    },
  }),
  route({
    method: 'PATCH',
    path: '/devices/:id/push-token',
    auth: true,
    body: pushModeBody,
    handle: async ({ auth, params, body }) => {
      await setPushMode(requireOwnDevice(params.id, auth.deviceId), body.pushMode);
      return { ok: true };
    },
  }),
  route({
    method: 'PUT',
    path: '/devices/:id/signed-prekey',
    auth: true,
    body: signedPrekeyBody,
    handle: async ({ auth, params, body }) => {
      await rotateSignedPrekey(requireOwnDevice(params.id, auth.deviceId), body);
      return { ok: true };
    },
  }),
]);
