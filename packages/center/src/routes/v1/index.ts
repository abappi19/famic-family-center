import { Elysia } from 'elysia';

import { directoryRoute } from './directory.route';
import { lastSeenRoute } from './last-seen.route';
import { presenceRoute } from './presence.route';
import { realtimeRoutes } from './realtime';

/** The center protocol's own routes: realtime tokens, presence, last seen and the directory. */
export const v1Routes = new Elysia({ prefix: '/v1' })
  .use(realtimeRoutes)
  .use(presenceRoute)
  .use(lastSeenRoute)
  .use(directoryRoute);
