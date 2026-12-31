# apps/family-center — notes

Scope: the family center packaged for a Supabase project: one Edge Function per API path, the
local stack on Podman, and the deploy guides in `docs/`.

Connected to: [@famic/center](../../../packages/center/notes/center.md) (the code it hosts),
[ffc-cli](../../../packages/ffc-cli/notes/README.md) (deploys it), the web
[console](../../web/notes/console.md).

- [x] `api`, one Edge Function with every route, bundled by `build.ts`: the descriptor's
      `endpoints.api` is `<url>/functions/v1/api`, so an app warms one function
- [x] `famic-center` (the descriptor) and `invites` (the invite preview) stay as their own functions,
      because a join link names `<url>/functions/v1` and a device reads them there first
- [x] An update deletes the 16 one-path functions older releases deployed
- [x] A local stack on the Mac: `scripts/local.sh up` starts Supabase on Podman and serves the
      functions; `down` stops them and keeps the data ([local.md](../docs/local.md))
- [x] A smoke check over HTTP against a running local center, owner invite included
- [x] A realtime row-level security check
- [x] A deploy guide for your own Supabase project ([deploy.md](../docs/deploy.md))
- [x] Your own server: Supabase's self-hosting setup in Docker with Caddy ([server.md](../docs/server.md))
- [ ] Planned: the real deploy and both phones joining it (famic-experience plan, P3)

## Open work

Workspace plan: `draft/famic/famic-family-center/` and the famic-experience plan.
