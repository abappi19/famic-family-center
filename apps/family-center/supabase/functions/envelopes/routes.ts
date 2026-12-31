import {
  ackEnvelopesBody,
  pullEnvelopesBody,
  sendEnvelopesBody,
} from '@famic/center/schemas/envelope.schema';
import { requireDevice } from '@famic/center/services/own-device.service';
import {
  acknowledgeEnvelopes,
  PULL_LIMIT,
  pendingCount,
  pendingEnvelopes,
  pullPage,
  storeEnvelopes,
  takeDropped,
} from '@famic/center/services/envelope.service';
import { refusedHint } from '@famic/center/services/media-rules.service';

import { route } from '../_shared/handler';
import { waitUntil } from '../_shared/runtime';

export const routes = [
  route({
    method: 'GET',
    path: '/envelopes',
    auth: true,
    handle: async ({ auth }) => {
      const device = requireDevice(auth.deviceId);
      const rows = await pendingEnvelopes(device);
      // How many were dropped past the cap; the client says so in the thread.
      return { envelopes: rows, hasMore: rows.length === PULL_LIMIT, dropped: takeDropped(device) };
    },
  }),
  route({
    method: 'POST',
    path: '/envelopes',
    auth: true,
    body: sendEnvelopesBody,
    handle: async ({ auth, body }) => {
      const sender = { userId: auth.user.id, deviceId: requireDevice(auth.deviceId) };
      if (body.ack?.length) await acknowledgeEnvelopes(sender.deviceId, body.ack);
      // Answered 200 with nothing stored, not an error: see the Elysia route.
      const refused = await refusedHint(auth.user.id, body.hint);
      if (refused) return { envelopes: [], refused };
      return { envelopes: await storeEnvelopes(sender, body.messages, body, waitUntil) };
    },
  }),
  route({
    method: 'POST',
    path: '/envelopes/ack',
    auth: true,
    body: ackEnvelopesBody,
    handle: async ({ auth, body }) => ({
      deleted: await acknowledgeEnvelopes(requireDevice(auth.deviceId), body.ids),
    }),
  }),
  route({
    method: 'POST',
    path: '/envelopes/pull',
    auth: true,
    body: pullEnvelopesBody,
    handle: ({ auth, body }) => pullPage(requireDevice(auth.deviceId), body.ack),
  }),
  route({
    method: 'GET',
    path: '/envelopes/count',
    auth: true,
    handle: async ({ auth }) => ({ count: await pendingCount(requireDevice(auth.deviceId)) }),
  }),
];
