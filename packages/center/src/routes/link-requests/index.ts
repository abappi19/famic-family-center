import { Elysia } from 'elysia';

import { createLinkRequest } from '../../services/link-request.service';
import { linkRequestIdRoute } from './[id]';
import { createLinkRequestBody } from '../../schemas/link-request.schema';

/**
 * Linking a signed-out client by QR code: it creates a request here and shows the id and its
 * public key as a QR code, a signed-in device approves it, and the client waits for its sealed
 * session token.
 */
export const linkRequestRoutes = new Elysia({ prefix: '/link-requests' })
  .post('/', ({ body }) => createLinkRequest({ ...body, platform: body.platform ?? null }), {
    body: createLinkRequestBody,
  })
  .use(linkRequestIdRoute);
