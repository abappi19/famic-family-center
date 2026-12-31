import { Elysia } from 'elysia';

import { authMiddleware, requireDevice } from '../../middlewares/auth.middleware';
import { ackAttachment, fetchAttachment } from '../../services/attachment.service';
import { attachmentParams } from '../../schemas/attachment.schema';

export const attachmentRoute = new Elysia()
  .use(authMiddleware)
  .post(
    '/:id/ack',
    async ({ deviceId, params }) => {
      const device = requireDevice(deviceId);
      await ackAttachment(device, params.id);
      return { ok: true };
    },
    { params: attachmentParams },
  )
  .get(
    '/:id',
    async ({ deviceId, params }) => {
      const device = requireDevice(deviceId);
      const file = await fetchAttachment(device, params.id);
      if ('url' in file)
        return new Response(null, {
          status: 302,
          headers: { location: file.url, 'cache-control': 'no-store' },
        });
      return new Response(file.bytes, {
        headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' },
      });
    },
    { params: attachmentParams },
  );
