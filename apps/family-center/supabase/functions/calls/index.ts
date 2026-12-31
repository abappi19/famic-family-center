import { iceServersFor } from '@famic/center/services/ice-servers.service';

import { route } from '../_shared/handler';
import { serve } from '../_shared/runtime';

serve([
  route({
    method: 'GET',
    path: '/calls/ice-servers',
    auth: true,
    handle: ({ auth, set }) => {
      set.headers['cache-control'] = 'no-store';
      return iceServersFor(auth.user.id);
    },
  }),
]);
