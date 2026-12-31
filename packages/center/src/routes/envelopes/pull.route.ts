import { Elysia } from 'elysia';

import { authMiddleware, requireDevice } from '../../middlewares/auth.middleware';
import { pullPage } from '../../services/envelope.service';
import { pullEnvelopesBody } from '../../schemas/envelope.schema';

/** Acknowledges `ack`, then answers the next page: an ack and a `GET /envelopes` in one request. */
export const pullRoute = new Elysia({ prefix: '/pull' })
  .use(authMiddleware)
  .post('/', ({ deviceId, body }) => pullPage(requireDevice(deviceId), body.ack), {
    body: pullEnvelopesBody,
  });
