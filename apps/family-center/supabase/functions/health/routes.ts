import { health } from '@famic/center/services/health.service';

import { route } from '../_shared/handler';

export const routes = [
  route({
    method: 'GET',
    path: '/health',
    handle: ({ request, set }) => {
      // The version gate reads it, so it is never served from a cache.
      set.headers['cache-control'] = 'no-store';
      return health(Boolean(new URL(request.url).searchParams.get('deep')));
    },
  }),
];
