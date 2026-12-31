import { Elysia } from 'elysia';

import { health } from '../services/health.service';
import { healthQuery } from '../schemas/health.schema';

/**
 * The container's healthcheck. `?deep=1` also asks the database, for the admin panel and uptime
 * checks; the plain one stays cheap. `sha` is the commit the image was built from, when given.
 */
export const healthRoute = new Elysia().get(
  '/health',
  ({ query, set }) => {
    // The version gate reads it, so it is never served from a cache.
    (set.headers ??= {})['cache-control'] = 'no-store';
    return health(Boolean(query.deep));
  },
  { query: healthQuery },
);
