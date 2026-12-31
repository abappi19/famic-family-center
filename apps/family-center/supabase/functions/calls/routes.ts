import { iceServersFor } from '@famic/center/services/ice-servers.service';

import { route } from '../_shared/handler';

export const routes = [
  route({
    method: 'GET',
    path: '/calls/ice-servers',
    auth: true,
    handle: ({ auth, set }) => {
      set.headers['cache-control'] = 'no-store';
      return iceServersFor(auth.user.id);
    },
  }),
];
