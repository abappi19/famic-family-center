import { Elysia } from 'elysia';

import { authMiddleware, requireDevice } from '../../middlewares/auth.middleware';
import {
  acknowledgeEnvelopes,
  PULL_LIMIT,
  pendingEnvelopes,
  storeEnvelopes,
  takeDropped,
} from '../../services/envelope.service';
import { refusedHint } from '../../services/media-rules.service';
import { ackRoute } from './ack.route';
import { countRoute } from './count.route';
import { pullRoute } from './pull.route';
import { sendEnvelopesBody } from '../../schemas/envelope.schema';

export const envelopeRoutes = new Elysia({ prefix: '/envelopes' })
  .use(authMiddleware)
  .get('/', async ({ deviceId }) => {
    const device = requireDevice(deviceId);
    const rows = await pendingEnvelopes(device);
    // How many were dropped past the cap; the client says so in the thread.
    return { envelopes: rows, hasMore: rows.length === PULL_LIMIT, dropped: takeDropped(device) };
  })
  .post(
    '/',
    async ({ user, deviceId, body }) => {
      const sender = { userId: user.id, deviceId: requireDevice(deviceId) };
      if (body.ack?.length) await acknowledgeEnvelopes(sender.deviceId, body.ack);
      // Answered 200 with nothing stored, not an error: an app from before family rules would
      // otherwise retry it forever and hold up every message after it in that chat.
      const refused = await refusedHint(user.id, body.hint);
      if (refused) return { envelopes: [], refused };
      return { envelopes: await storeEnvelopes(sender, body.messages, body) };
    },
    { body: sendEnvelopesBody },
  )
  .use(ackRoute)
  .use(pullRoute)
  .use(countRoute);
