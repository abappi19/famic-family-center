# Family center functions

One Supabase Edge Function per top-level API path. The app calls `endpoints.api` =
`<supabase url>/functions/v1`, so `POST <api>/auth/login` reaches the `auth` function with the path
`/auth/login`, and every path stays the same as on the Bun host.

Each function is a short list of routes over the services in `@famic/center`. The logic lives in
the services, so a function never copies it.

## Layout

- `_shared/handler.ts`: `route()` and `createHandler()`. These do the same work as the hooks in
  `packages/center/src/app.ts`: CORS, security headers, the per-IP wall, the 2 MB body cap, the
  version gates, auth, validation, rate budgets, ETags and the error mapping.
- `_shared/runtime.ts`: sets the Supabase drivers once per isolate, exports `endpoints` (for the
  descriptor), and `serve(routes, options)`.
- `<name>/index.ts`: the function. `build.ts` bundles it into `<name>/bundle.js` (gitignored), which
  is the `entrypoint` set in `config.jsonc`.

## Add a function

1. Create `<name>/index.ts`. Name it after the path's first segment, for example `devices` for
   `/devices/...`:

   ```ts
   import { deviceNameBody } from '@famic/center/schemas/device.schema';
   import { requireDevice } from '@famic/center/services/own-device.service';
   import { renameDevice } from '@famic/center/services/device-registration.service';

   import { route } from '../_shared/handler';
   import { serve } from '../_shared/runtime';

   serve([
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
   ]);
   ```

2. Add `"<name>": { "verify_jwt": false, "entrypoint": "./functions/<name>/bundle.js" }` to
   `functions` in `../config.jsonc`. `build.ts` and `ffc deploy` find the function by its folder.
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
- Pass `{ after: announceFamilyChange }` to `serve` in a function whose writes change a family
  (`families`, `invites`). It runs after each response through `EdgeRuntime.waitUntil`.
- The admin function also needs the admin CORS from `services/admin/admin-cors.service.ts`, which
  the handler doesn't add yet.

## Test

- Handler: `bunx vitest run` in `apps/family-center`, which mocks the services (see
  `_shared/__tests__/handler.test.ts`).
- Locally: `bun run build`, then `curl http://127.0.0.1:54321/functions/v1/<path>` against
  `supabase functions serve`. Compare the response with the route tests in
  `packages/center/src/__tests__/`, which pin the response bodies.
