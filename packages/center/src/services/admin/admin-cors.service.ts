import { ADMIN_API_PREFIX } from '@famic/shared';
import { Elysia } from 'elysia';

import { env } from '../../config/env.service';

/**
 * CORS for `/admin/api/v1` only: the panel's origins, whatever the center's own `allowedOrigins`
 * say. Mounted before the core's CORS, whose `onRequest` answers every preflight itself and would
 * refuse the `x-famic-admin` header.
 *
 * ponytail: the core's CORS still adds its own allow-origin to admin responses for the owner's extra
 * origins. Only simple GETs (meta) can use that; everything with a token or a JSON body is
 * preflighted, and the preflight here refuses them.
 */
export const adminCors = new Elysia({ name: 'admin-cors' }).onRequest(({ request, set }) => {
  if (!new URL(request.url).pathname.includes(ADMIN_API_PREFIX)) return;
  const origin = request.headers.get('origin');
  const allowed = origin !== null && env.adminOrigins.includes(origin);
  const headers: Record<string, string> = { vary: 'Origin' };
  if (allowed) headers['access-control-allow-origin'] = origin;

  if (request.method === 'OPTIONS') {
    if (allowed) {
      headers['access-control-allow-methods'] = 'GET, POST, PATCH, DELETE';
      headers['access-control-allow-headers'] =
        'authorization, content-type, x-famic-admin, x-region';
      headers['access-control-max-age'] = '86400';
    }
    return new Response(null, { status: 204, headers });
  }
  Object.assign((set.headers ??= {}), headers);
});
