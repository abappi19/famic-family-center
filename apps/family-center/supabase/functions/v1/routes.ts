import { lastSeenQuery, presenceBody } from '@famic/center/schemas/v1.schema';
import { directoryOf } from '@famic/center/services/family-directory.service';
import { requireDevice } from '@famic/center/services/own-device.service';
import { lastSeenOf, notePresenceState } from '@famic/center/services/presence.service';
import { mintRealtimeToken } from '@famic/center/services/realtime-token.service';

import { route } from '../_shared/handler';

/** The center protocol's own routes: realtime tokens, presence, last seen and the directory. */
export const routes = [
  route({
    method: 'POST',
    path: '/v1/realtime/token',
    auth: true,
    handle: ({ auth }) => mintRealtimeToken(auth.user.id, requireDevice(auth.deviceId)),
  }),
  route({
    method: 'POST',
    path: '/v1/presence',
    auth: true,
    body: presenceBody,
    handle: async ({ auth, body }) => {
      await notePresenceState(auth.user.id, body);
      return { ok: true };
    },
  }),
  route({
    method: 'GET',
    path: '/v1/last-seen',
    auth: true,
    query: lastSeenQuery,
    handle: ({ auth, query }) => lastSeenOf(auth.user.id, query.userIds.split(',')),
  }),
  route({
    method: 'GET',
    path: '/v1/directory',
    auth: true,
    handle: ({ auth }) => directoryOf(auth.user.id),
  }),
];
