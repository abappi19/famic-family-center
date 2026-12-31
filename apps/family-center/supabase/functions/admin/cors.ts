import { env } from '@famic/center/config/env.service';

/**
 * `adminCors` in `services/admin/admin-cors.service.ts`, around a function's handler: the panel's
 * origins (`FAMIC_ADMIN_ORIGINS`) get their own preflight answer, with the `x-famic-admin` header
 * the shared handler's CORS would refuse, and the same origin headers on every other response.
 * The handler's own CORS headers win where they overlap, as the core's do after `adminCors`.
 */
export const withAdminCors =
  <A extends unknown[]>(handler: (request: Request, ...rest: A) => Promise<Response>) =>
  async (request: Request, ...rest: A) => {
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
    const response = await handler(request, ...rest);
    const merged = new Response(response.body, response);
    for (const [name, value] of Object.entries(headers))
      if (!merged.headers.has(name)) merged.headers.set(name, value);
    return merged;
  };
