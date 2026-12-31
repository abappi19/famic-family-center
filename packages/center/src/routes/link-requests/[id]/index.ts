import { Elysia } from 'elysia';

import { authMiddleware, requireDevice } from '../../../middlewares/auth.middleware';
import { approveLinkRequest, waitForLinkRequest } from '../../../services/link-request.service';
import { approveLinkRequestBody, waitLinkRequestQuery } from '../../../schemas/link-request.schema';

const iso = (time: number) => new Date(time).toISOString();

export const linkRequestIdRoute = new Elysia({ prefix: '/:id' })
  /**
   * The requester long-polls with `?wait=1` (held up to 8 s until approved); the approving device
   * reads it once, straight away.
   */
  .get(
    '/',
    async ({ params, query }) => {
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
    { query: waitLinkRequestQuery },
  )
  .use(authMiddleware)
  .post(
    '/approve',
    async ({ params, body, user, deviceId }) => {
      const parentDeviceId = requireDevice(deviceId);
      await approveLinkRequest(params.id, body.publicKey, user, parentDeviceId);
      return { ok: true };
    },
    { body: approveLinkRequestBody },
  );
