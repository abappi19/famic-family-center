import { bundlesQuery, userAvatarParams } from '@famic/center/schemas/user.schema';
import { readAvatar } from '@famic/center/services/avatar.service';
import { takeBundles } from '@famic/center/services/bundle.service';
import { requireSharedFamily } from '@famic/center/services/family-access.service';
import { requireDevice } from '@famic/center/services/own-device.service';

import { route } from '../_shared/handler';

export const routes = [
  route({
    method: 'GET',
    path: '/users/:id/bundles',
    auth: true,
    query: bundlesQuery,
    handle: async ({ auth, params, query }) => {
      // A session still linking (no device yet) has nothing to start a session from.
      const deviceId = requireDevice(auth.deviceId);
      // Each call spends the target's one-time prekeys, so it is limited per caller.
      await requireSharedFamily(auth.user.id, params.id!);
      return {
        bundles: await takeBundles(params.id!, {
          deviceId: query.deviceId,
          exceptDeviceId: deviceId,
        }),
      };
    },
  }),
  // A family member's photo. The hash is in the path, so a new photo is a new URL.
  route({
    method: 'GET',
    path: '/users/:id/avatar/:hash',
    auth: true,
    params: userAvatarParams,
    handle: async ({ auth, params }) =>
      new Response(await readAvatar(auth.user.id, params.id!, params.hash!), {
        headers: {
          'content-type': 'image/webp',
          'cache-control': 'private, max-age=31536000, immutable',
          etag: `"${params.hash}"`,
        },
      }),
  }),
];
