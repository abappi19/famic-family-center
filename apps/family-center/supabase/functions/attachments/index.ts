import { attachmentParams, uploadAttachmentQuery } from '@famic/center/schemas/attachment.schema';
import {
  ackAttachment,
  fetchAttachment,
  storeAttachment,
} from '@famic/center/services/attachment.service';
import { requireDevice } from '@famic/center/services/own-device.service';

import { route } from '../_shared/handler';
import { serve } from '../_shared/runtime';

serve([
  route({
    method: 'POST',
    path: '/attachments',
    auth: true,
    query: uploadAttachmentQuery,
    // The body is the raw ciphertext, so the handler doesn't parse it (it isn't JSON).
    handle: async ({ auth, query, request }) => {
      requireDevice(auth.deviceId);
      const bytes = new Uint8Array(await request.arrayBuffer());
      return { attachment: await storeAttachment(auth.user.id, query.to.split(','), bytes) };
    },
  }),
  route({
    method: 'POST',
    path: '/attachments/:id/ack',
    auth: true,
    params: attachmentParams,
    handle: async ({ auth, params }) => {
      await ackAttachment(requireDevice(auth.deviceId), params.id);
      return { ok: true };
    },
  }),
  route({
    method: 'GET',
    path: '/attachments/:id',
    auth: true,
    params: attachmentParams,
    handle: async ({ auth, params }) => {
      const file = await fetchAttachment(requireDevice(auth.deviceId), params.id);
      if ('url' in file)
        return new Response(null, {
          status: 302,
          headers: { location: file.url, 'cache-control': 'no-store' },
        });
      return new Response(file.bytes, {
        headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' },
      });
    },
  }),
]);
