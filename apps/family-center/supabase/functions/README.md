# Family center functions

`api` serves every route. The descriptor's `endpoints.api` is `<supabase url>/functions/v1/api`, so
`POST <api>/auth/login` reaches `api` with the path `/api/auth/login`, the handler drops the `/api`,
and every path stays the same as on the Bun host. One function means an app warms one instance.

Two small functions stay beside it, because a join link names `<supabase url>/functions/v1` and a
device reads the descriptor (`famic-center`) and previews an invite (`invites`) there before it knows
the `api` address. Every other path, `/auth/login` for one, goes through `api`.

Each function is a short list of routes over the services in `@famic/center`. The logic lives in
the services, so a function never copies it.

## Layout

- `_shared/handler.ts`: `route()` and `createHandler()`. These do the same work as the hooks in
  `packages/center/src/app.ts`: CORS, security headers, the per-IP wall, the 2 MB body cap, the
  version gates, auth, validation, rate budgets, ETags and the error mapping.
- `_shared/runtime.ts`: sets the Supabase drivers once per isolate, exports `endpoints` (for the
  descriptor), and `serve(routes, options)`.
- `<name>/routes.ts`: the routes for one top-level path.
- `api/index.ts`: every `routes.ts` in one `serve()`, with the families write hook and the admin
  CORS for `/admin/` paths.
- `famic-center/index.ts` and `invites/index.ts`: the two one-path functions, `serve(routes)`. `build.ts` bundles each
  `index.ts` into `<name>/bundle.js` (gitignored), the `entrypoint` set in `config.jsonc`.

## Add a route

1. Add it to the `routes` list in `<name>/routes.ts`, where `<name>` is the path's first segment,
   for example `devices` for `/devices/...`:

   ```ts
   route({
     method: 'PUT',
     path: '/devices/:id/name',
     auth: true,
     body: deviceNameBody,
     handle: async ({ auth, params, body }) => {
       requireDevice(auth.deviceId);
       await renameDevice(auth.user.id, params.id, body.name);
       return { ok: true };
     },
   }),
   ```

2. A new first segment gets its own `<name>/routes.ts` exporting `routes`, spread into the list in
   `api/index.ts`. It needs no function of its own.
3. Run `bun run build` in `apps/family-center`. `supabase functions serve` picks up the new bundle
   on the next request.

## Rules for a route

- `path` uses Elysia's pattern, with the same string the Elysia route has (`/families/:id`). The
  rate budgets (`ROUTE_BUDGETS`) and ETags (`ETAG_ROUTES`) look the route up by that string, so it
  has to match.
- Import services by file, for example `@famic/center/services/<x>.service`, and never
  `@famic/center` itself or a route file. Those pull in Elysia and every route, and each function
  should bundle only what it uses.
- Take `body`, `query` and `params` from `@famic/center/schemas/<group>.schema`, the same schemas
  the Elysia route uses. A failed check returns Elysia's 400 body. A new schema goes in that file,
  written with `t` from `@famic/center/utils/schema.util`, which also registers Elysia's string
  formats (`uuid`, `date`).
- `PUT /me/avatar` sends a multipart photo, which the handler doesn't parse: that route reads
  `request.formData()` itself and checks the 10 MB cap the Elysia route sets.
- Throw `status(code, body)` from `@famic/center/utils/http-error.util` and the handler answers with
  that status and body. Set headers or a non-200 status through `set`, as in Elysia.
- `auth: true` gives `auth` = `{ user, sessionId, deviceId }`, with the same 401 bodies that
  `authMiddleware` sends.
- `api` (and the older `families` and `invites` functions) passes `{ after: announceFamilyChange }`
  to `serve`. It runs after each response through `EdgeRuntime.waitUntil` and does nothing but for
  a write under `/families/:id`.
- Admin paths get the admin panel's CORS from `admin/cors.ts`, which `api` wraps around `/admin/`
  paths and the older `admin` function around everything.

## Test

- Handler: `bunx vitest run` in `apps/family-center`, which mocks the services (see
  `_shared/__tests__/handler.test.ts`).
- Locally: `bun run build`, then `curl http://127.0.0.1:54321/functions/v1/api/<path>` against
  `supabase functions serve`. Compare the response with the route tests in
  `packages/center/src/__tests__/`, which pin the response bodies.
