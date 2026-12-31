import { Elysia } from 'elysia';

import { authMiddleware, requireDevice } from '../../middlewares/auth.middleware';
import { storeUpload } from '../../services/attachment.service';
import { attachmentRoute } from './[id].route';
import { uploadAttachmentQuery } from '../../schemas/attachment.schema';

/**
 * The body is the raw ciphertext (`application/octet-stream`); `to` lists the device ids that may
 * fetch it, the same devices the message carrying its key goes to.
 */
export const attachmentRoutes = new Elysia({ prefix: '/attachments' })
  .use(authMiddleware)
  .post(
    '/',
    async ({ user, deviceId, query, request }) => {
      requireDevice(deviceId);
      return { attachment: await storeUpload(user.id, query.to.split(','), request) };
    },
    { parse: 'none', query: uploadAttachmentQuery },
  )
  .use(attachmentRoute);
