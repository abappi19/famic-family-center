import { Elysia } from 'elysia';

import { authenticate, bearerToken } from '../services/session.service';

// Framework-free, so services and other runtimes import them without Elysia; routes keep this path.
export { requireDevice } from '../services/own-device.service';
export { toPublicUser, type PublicUser } from '../utils/public-user.util';

/** Reads the bearer token from the `authorization` header. The WebSocket authenticates on its own. */
export const authMiddleware = new Elysia({ name: 'auth' }).derive(
  { as: 'scoped' },
  ({ headers, request }) =>
    authenticate(bearerToken(headers.authorization), { cached: request.method === 'GET' }),
);
