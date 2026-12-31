/**
 * The Elysia app's hooks (`packages/center/src/app.ts`) for one Edge Function, without Elysia: a
 * router over the function's routes, CORS, security headers, the per-IP wall, the body cap, the
 * version gates, auth, validation, rate budgets, ETags and the error mapping, in the same order and
 * with the same bodies, so the app can't tell a function from famic-api.
 */
import { type Static, type TSchema } from '@sinclair/typebox';

import { env } from '@famic/center/config/env.service';
import { DESCRIPTOR_PATH, FAMIC_CENTER_PATH, PROTOCOL } from '@famic/center/consts/center.const';
import { MAX_JSON_BODY, SECURITY_HEADERS } from '@famic/center/consts/http.const';
import { loadSettings } from '@famic/center/services/center-settings.service';
import { isOlder } from '@famic/center/services/client-version.service';
import {
  checkRate,
  checkRouteBudgets,
  clientIp,
  FAILURE_STATUSES,
  GLOBAL_IP_LIMIT,
  MINUTE,
  recordFailure,
} from '@famic/center/services/rate-limit.service';
import { type Auth, authenticate, bearerToken } from '@famic/center/services/session.service';
import { ETAG_ROUTES, withEtag } from '@famic/center/utils/etag.util';
import { HttpError } from '@famic/center/utils/http-error.util';

import { mapError, validate } from './errors.util';
import { cors } from './headers.util';

export type { Auth } from '@famic/center/services/session.service';

/** Paths outside the per-IP wall: the healthcheck and both descriptor paths. */
const WALL_EXEMPT = new Set(['/health', DESCRIPTOR_PATH, FAMIC_CENTER_PATH]);

type Set = { status?: number; headers: Record<string, string> };
type Context<B, Q, A> = {
  request: Request;
  params: Record<string, string>;
  query: Q;
  body: B;
  set: Set;
  auth: A;
  /** The caller's address, as `clientIp` reads it (`TRUST_PROXY` decides which header counts). */
  ip: string;
};
type Infer<S> = S extends TSchema ? Static<S> : undefined;

export type Route<B = TSchema | undefined, Q = TSchema | undefined, A extends boolean = boolean> = {
  method: string;
  /** Elysia's pattern, `:name` for a param, so budgets and ETags find it in their tables. */
  path: string;
  body?: B;
  query?: Q;
  /** Checked like Elysia's `params` (a uuid id gives 400, not a database error); still strings. */
  params?: TSchema;
  /** Bearer token required: `auth` is the session, as `authMiddleware` derives it. */
  auth?: A;
  handle(ctx: Context<Infer<B>, Infer<Q>, A extends true ? Auth : undefined>): unknown;
};

/** Typed identity, so a route's handler sees its own body, query and auth types. */
export const route = <
  B extends TSchema | undefined,
  Q extends TSchema | undefined,
  A extends boolean = false,
>(
  r: Route<B, Q, A>,
) => r as unknown as Route;

export type Options = {
  /** Runs after every response, as `onAfterResponse` (the families function's `announceFamilyChange`). */
  after?: (method: string, path: string, status: number) => Promise<unknown>;
  /** Work that must outlive the response (`EdgeRuntime.waitUntil`). */
  waitUntil?: (work: Promise<unknown>) => void;
};

export type Info = { remoteAddr?: { hostname?: string } };

/**
 * The route path of a request: without the gateway's `/functions/v1` prefix (it may or may not
 * leave it on) and the router's `/api`, so `/functions/v1/api/families` and `/families` match the
 * same route.
 */
export function routePath(url: URL) {
  const path = url.pathname.replace(/^\/functions\/v1(?=\/)/, '').replace(/^\/api(?=\/)/, '');
  return path.length > 1 ? path.replace(/\/$/, '') : path;
}

const compile = (path: string) =>
  new RegExp(`^${path.replace(/:(\w+)/g, (_, name) => `(?<${name}>[^/]+)`)}$`);

/** One function's request handler. `runtime.ts` serves it; tests call it directly. */
export function createHandler(routes: Route[], options: Options = {}) {
  const table = routes.map((r) => ({ ...r, regex: compile(r.path) }));
  const later = options.waitUntil ?? ((work) => void work);

  return async (request: Request, info?: Info): Promise<Response> => {
    const url = new URL(request.url);
    const path = routePath(url);
    const set: Set = { headers: {} };
    let response: Response;
    try {
      response = await run(request, url, path, set, info);
    } catch (error) {
      const mapped = mapError(error, request, path);
      if (mapped.status === 429)
        set.headers['retry-after'] = String(
          (mapped.body as { retryAfter?: number })?.retryAfter ?? 60,
        );
      response = json(mapped.status, mapped.body, set.headers);
    }
    if (options.after) later(options.after(request.method, path, response.status).catch(() => {}));
    return response;
  };

  async function run(request: Request, url: URL, path: string, set: Set, info?: Info) {
    await loadSettings();
    cors(request, set.headers);
    if (request.method === 'OPTIONS') {
      set.headers['access-control-max-age'] = '86400';
      return new Response(null, { status: 204, headers: set.headers });
    }
    Object.assign(set.headers, SECURITY_HEADERS);
    const ip = clientIp({
      request,
      server: { requestIP: () => ({ address: info?.remoteAddr?.hostname ?? 'unknown' }) },
    });
    if (!WALL_EXEMPT.has(path)) checkRate(`ip:${ip}`, GLOBAL_IP_LIMIT, MINUTE);
    const length = Number(request.headers.get('content-length') ?? 0);
    if (length > MAX_JSON_BODY && !path.startsWith('/attachments') && path !== '/me/avatar')
      return json(413, { error: 'That request is too large' }, set.headers);
    const minimum = env.minClientVersion;
    const version = request.headers.get('x-famic-version');
    if (minimum && version && isOlder(version, minimum))
      return json(426, { error: 'Update Famic to keep using it', minimum }, set.headers);
    const protocol = Number(request.headers.get('x-famic-protocol') ?? PROTOCOL.min);
    if (!(protocol >= PROTOCOL.min && protocol <= PROTOCOL.max))
      return json(
        426,
        { error: 'This center needs a different version of Famic', protocol: PROTOCOL },
        set.headers,
      );

    let params: Record<string, string> = {};
    const found = table.find((r) => {
      const match = r.method === request.method && r.regex.exec(path);
      if (match) params = { ...match.groups };
      return !!match;
    });
    if (!found) return json(404, { error: 'No such endpoint' }, set.headers);

    let raw: unknown;
    if (request.headers.get('content-type')?.includes('application/json')) {
      const text = await request.text();
      try {
        raw = text ? JSON.parse(text) : undefined;
      } catch {
        return json(400, { error: 'Bad Request' }, set.headers);
      }
    }
    const auth = found.auth
      ? await authenticate(bearerToken(request.headers.get('authorization')), {
          cached: request.method === 'GET',
        })
      : undefined;
    validate('params', found.params, params);
    const query = validate('query', found.query, Object.fromEntries(url.searchParams));
    const body = validate('body', found.body, raw);
    const who = { ip, userId: auth?.user.id, deviceId: auth?.deviceId, body };
    await checkRouteBudgets(request.method, found.path, who);

    let result: unknown;
    try {
      result = await found.handle({ request, params, query, body, set, auth, ip } as never);
    } catch (error) {
      if (error instanceof HttpError && FAILURE_STATUSES.has(error.status))
        await recordFailure(request.method, found.path, who);
      throw error;
    }
    if (result instanceof Response) {
      const merged = new Response(result.body, result);
      for (const [k, v] of Object.entries(set.headers))
        if (!merged.headers.has(k)) merged.headers.set(k, v);
      return merged;
    }
    const code = set.status ?? 200;
    if (
      request.method === 'GET' &&
      code === 200 &&
      result &&
      typeof result === 'object' &&
      ETAG_ROUTES.has(found.path)
    ) {
      const { headers, notModified } = withEtag(request, result);
      Object.assign(set.headers, headers);
      if (notModified) return new Response(null, { status: 304, headers: set.headers });
    }
    return json(code, result, set.headers);
  }
}

const json = (code: number, body: unknown, headers: Record<string, string>) =>
  new Response(JSON.stringify(body), {
    status: code,
    headers: { ...headers, 'content-type': 'application/json' },
  });
