import { Elysia } from 'elysia';

import { authMiddleware, requireDevice } from '../../middlewares/auth.middleware';
import { acknowledgeEnvelopes } from '../../services/envelope.service';
import { ackEnvelopesBody } from '../../schemas/envelope.schema';

export const ackRoute = new Elysia({ prefix: '/ack' }).use(authMiddleware).post(
  '/',
  async ({ deviceId, body }) => ({
    deleted: await acknowledgeEnvelopes(requireDevice(deviceId), body.ids),
  }),
  { body: ackEnvelopesBody },
);
