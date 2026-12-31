import { cors } from '@elysiajs/cors';
import { DrizzleQueryError } from 'drizzle-orm';
import { Elysia, ElysiaCustomStatusResponse } from 'elysia';

import { attachmentRoutes } from './routes/attachments';
import { authRoutes } from './routes/auth';
import { envelopeRoutes } from './routes/envelopes';
import { gifRoutes } from './routes/gifs';
import { callRoutes } from './routes/calls';
import { familyRoutes } from './routes/families';
import { inviteRoutes } from './routes/invites';
import { userRoutes } from './routes/users';
import { wsRoute } from './routes/ws.route';
import { isOlder } from './services/client-version.service';
import {
  checkRate,
  checkRouteBudgets,
  clientIp,
  FAILURE_STATUSES,
  GLOBAL_IP_LIMIT,
  MINUTE,
  recordFailure,
} from './services/rate-limit.service';
import { announceFamilyChange } from './services/family-events.service';
import { deviceRoutes } from './routes/devices';
import { expenseRoutes } from './routes/families/[id]/expenses';
import { todoRoutes } from './routes/families/[id]/todos';
import { meRoute } from './routes/me';
import { relationshipRoutes } from './routes/families/[id]/relationships.route';
import { sharingRoutes } from './routes/sharing';
import { linkPreviewRoutes } from './routes/link-preview';
import { linkRequestRoutes } from './routes/link-requests';
import { linkRequestEventsRoute } from './routes/link-requests/[id]/events.route';
import { setDrivers } from './drivers';
import './drivers/defaults';
import { setCenterSetup } from './services/center-setup.service';
import type { CenterRuntime } from './runtime.type';
import { DESCRIPTOR_PATH, FAMIC_CENTER_PATH, PROTOCOL } from './consts/center.const';
import { descriptorRoute } from './routes/.well-known/famic-center.route';
import { healthRoute } from './routes/health.route';
import { v1Routes } from './routes/v1';
import { adminRoutes } from './routes/admin/api/v1';
import { adminCors } from './services/admin/admin-cors.service';
import { retentionRoute } from './routes/internal/retention.route';
import { env } from './config/env.service';
import { ETAG_ROUTES, withEtag } from './utils/etag.util';
import { HttpError } from './utils/http-error.util';
import { isAllowedOrigin, loadSettings } from './services/center-settings.service';
import { CORS_HEADERS, CORS_METHODS, MAX_JSON_BODY, SECURITY_HEADERS } from './consts/http.const';

const UPLOAD_PATHS = new Set(['/attachments', '/attachments/', '/me/avatar']);

/**
 * The Famic center API from a runtime's drivers, without `listen`, so each entry serves it its own
 * way and tests drive it through `app.handle(request)`.
 *
 * Every state-changing route authenticates with a bearer token in the `authorization` header, never
 * a cookie or any other ambient credential, so a cross-site request has nothing to ride on and CSRF
 * does not apply. CORS is still locked to the web client's origin as defence in depth.
 */
export function createApp(runtime: CenterRuntime) {
  const uploads = new Set<Request>();
  setDrivers(runtime.drivers);
  setCenterSetup(runtime.setup ?? {});
  const app = new Elysia()
    // Before CORS, which reads the allowed origins synchronously.
    .onRequest(async () => {
      await loadSettings();
    })
    .use(adminCors) // admin API: its own CORS, before the core's, which answers every preflight
    .use(
      cors({
        origin: (request) => isAllowedOrigin(request.headers.get('origin') ?? ''),
        methods: CORS_METHODS,
        allowedHeaders: CORS_HEADERS,
        credentials: false,
        maxAge: 86_400,
      }),
    )
    .onError(async ({ code, error, set, request, route, headers, server, body }) => {
      // A thrown `status(...)` arrives here with its status as the code; pass it through untouched.
      // Services throw the framework-free `HttpError`, which answers the same way.
      const thrown =
        error instanceof ElysiaCustomStatusResponse
          ? { status: error.code, body: error.response }
          : error instanceof HttpError
            ? error
            : null;
      if (thrown) {
        set.status = thrown.status;
        if (FAILURE_STATUSES.has(thrown.status) && route)
          await recordFailure(request.method, route, {
            ip: clientIp({ request, headers, server }),
            body,
          });
        if (thrown.status === 429) {
          const retryAfter = (thrown.body as { retryAfter?: number } | null)?.retryAfter;
          (set.headers ??= {})['retry-after'] = String(retryAfter ?? 60);
        }
        return thrown.body;
      }
      if (code === 'NOT_FOUND') {
        set.status = 404;
        return { error: 'No such endpoint' };
      }
      if (code === 'VALIDATION' || code === 'PARSE') {
        set.status = 400;
        return { error: error.message };
      }

      // A Drizzle error's message carries its params (password hashes, push tokens): log the driver's.
      const cause = error instanceof DrizzleQueryError ? error.cause : error;
      const { message, code: dbCode } = (cause ?? {}) as { message?: string; code?: string };
      // Postgres refused the text as a uuid (or another typed value), e.g. `/families/abc`.
      if (dbCode === '22P02') {
        set.status = 400;
        return { error: 'That id is not valid' };
      }

      set.status = 500;
      console.error(`${request.method} ${new URL(request.url).pathname}`, dbCode ?? code, message);
      return { error: 'Something went wrong' };
    })
    /**
     * Clients send `x-famic-version`. Below `MIN_CLIENT_VERSION` they get 426 and tell the user to
     * update, which is how a breaking change to the wire format is rolled out.
     */
    .onRequest(({ request, set, server }) => {
      Object.assign((set.headers ??= {}), SECURITY_HEADERS);

      const path = new URL(request.url).pathname;
      // Blanket per-IP wall before any route runs; the healthcheck and the descriptor are exempt.
      if (path !== '/health' && path !== DESCRIPTOR_PATH && path !== FAMIC_CENTER_PATH) {
        checkRate(`ip:${clientIp({ request, server })}`, GLOBAL_IP_LIMIT, MINUTE);
      }

      // The server accepts bodies up to an attachment's size; every other route stays at 2 MB, so a
      // big JSON body is refused before anything parses it. The profile photo caps its own file at
      // 10 MB: a cropped phone photo is often over 2 MB, and this early 413 (sent before the body is
      // read) reached the phone as a dropped connection. ponytail: trusts content-length; a chunked
      // body is still capped by the server's own limit in index.ts.
      const length = Number(request.headers.get('content-length') ?? 0);
      if (length > MAX_JSON_BODY && !path.startsWith('/attachments') && path !== '/me/avatar') {
        set.status = 413;
        return { error: 'That request is too large' };
      }

      const minimum = env.minClientVersion;
      const version = request.headers.get('x-famic-version');
      // A runtime's update check is the way out of this wall, so it is never behind it.
      const exempt = runtime.versionGateExempt?.includes(path);
      if (minimum && version && !exempt && isOlder(version, minimum)) {
        set.status = 426;
        return { error: 'Update Famic to keep using it', minimum };
      }

      // `X-Famic-Protocol`: a client built for a protocol this center doesn't speak is told so.
      const protocol = Number(request.headers.get('x-famic-protocol') ?? PROTOCOL.min);
      if (!(protocol >= PROTOCOL.min && protocol <= PROTOCOL.max)) {
        set.status = 426;
        return { error: 'This center needs a different version of Famic', protocol: PROTOCOL };
      }

      // An upload is held in memory until it's stored, so a small server caps how many run at once.
      const cap = runtime.maxUploadsInFlight;
      if (cap && request.method === 'POST' && UPLOAD_PATHS.has(path)) {
        if (uploads.size >= cap) {
          set.status = 503;
          (set.headers ??= {})['retry-after'] = '5';
          return { error: 'The center is busy, try again in a moment' };
        }
        uploads.add(request);
      }
    })
    // After auth (a route's own `derive`), so a budget can count the user and device. The per-route
    // numbers live in `rate-budget.const.ts`.
    .onBeforeHandle(async (context) => {
      const { request, route, headers, server } = context;
      const { user, deviceId } = context as { user?: { id: string }; deviceId?: string | null };
      await checkRouteBudgets(request.method, route, {
        ip: clientIp({ request, headers, server }),
        userId: user?.id,
        deviceId,
        body: context.body,
      });
    })
    // A GET list answers a repeat with 304 when `If-None-Match` still matches; others pass through.
    .onAfterHandle(({ request, route, response, set }) => {
      if (request.method !== 'GET' || (set.status ?? 200) !== 200) return;
      if (typeof response !== 'object' || !response || response instanceof Response) return;
      if (!ETAG_ROUTES.has(route.length > 1 ? route.replace(/\/$/, '') : route)) return;
      const { headers, notModified } = withEtag(request, response);
      Object.assign((set.headers ??= {}), headers);
      return notModified ?? undefined;
    })
    .onAfterResponse(({ request, set, path }) => {
      uploads.delete(request);
      void announceFamilyChange(request.method, path, Number(set.status ?? 200)).catch(() => {});
    })
    .use(healthRoute)
    .use(descriptorRoute(runtime.endpoints))
    .use(authRoutes)
    .use(meRoute)
    .use(deviceRoutes)
    .use(familyRoutes)
    .use(inviteRoutes)
    .use(userRoutes)
    .use(envelopeRoutes)
    .use(expenseRoutes)
    .use(todoRoutes)
    .use(relationshipRoutes)
    .use(sharingRoutes)
    .use(linkRequestRoutes)
    .use(attachmentRoutes)
    .use(linkPreviewRoutes)
    .use(gifRoutes)
    .use(callRoutes)
    .use(v1Routes)
    .use(retentionRoute)
    .use(adminRoutes(runtime.endpoints)); // admin API: /admin/api/v1 (PLAN 5.1)
  if (runtime.streams) app.use(wsRoute).use(linkRequestEventsRoute);
  for (const routes of runtime.routes ?? []) app.use(routes);
  return app;
}
