import {
  approveLinkRequestBody,
  createLinkRequestBody,
  waitLinkRequestQuery,
} from '@famic/center/schemas/link-request.schema';
import {
  approveLinkRequest,
  createLinkRequest,
  waitForLinkRequest,
} from '@famic/center/services/link-request.service';
import { requireDevice } from '@famic/center/services/own-device.service';

import { route } from '../_shared/handler';
import { serve } from '../_shared/runtime';

const iso = (time: number) => new Date(time).toISOString();

/** No `/events` stream: Edge Functions don't hold long connections, so the long poll is the channel. */
serve([
  route({
    method: 'POST',
    path: '/link-requests',
    body: createLinkRequestBody,
    handle: ({ body }) => createLinkRequest({ ...body, platform: body.platform ?? null }),
  }),
  // The requester long-polls with `?wait=1` (held up to 8 s); the approving device reads it once.
  route({
    method: 'GET',
    path: '/link-requests/:id',
    query: waitLinkRequestQuery,
    handle: async ({ params, query }) => {
      const { name, platform, createdAt, expiresAt, sealed } = await waitForLinkRequest(
        params.id,
        query.wait ? undefined : 0,
      );
      return {
        name,
        platform,
        createdAt: iso(createdAt.getTime()),
        expiresAt: iso(expiresAt.getTime()),
        sealed,
      };
    },
  }),
  route({
    method: 'POST',
    path: '/link-requests/:id/approve',
    auth: true,
    body: approveLinkRequestBody,
    handle: async ({ auth, params, body }) => {
      const parentDeviceId = requireDevice(auth.deviceId);
      await approveLinkRequest(params.id, body.publicKey, auth.user, parentDeviceId);
      return { ok: true };
    },
  }),
]);
