# apps/family-center — notes

Scope: the family center packaged for a Supabase project: one Edge Function per API path, the
local stack on Podman, and the deploy guides in `docs/`.

Connected to: [@famic/center](../../../packages/center/notes/center.md) (the code it hosts),
[ffc-cli](../../../packages/ffc-cli/notes/README.md) (deploys it), the web
[console](../../web/notes/console.md).

- [x] One Edge Function per API path (auth, devices, envelopes, families, invites, attachments,
      gifs, link previews, calls, sharing, me, users, admin, health, the descriptor), bundled by
      `build.ts`
- [x] `api`, one function with every route: the descriptor's `endpoints.api` is
      `<url>/functions/v1/api`, so an app warms one function. The one-path functions stay for apps
      that saved `<url>/functions/v1`
- [x] A local stack on the Mac: `scripts/local.sh up` starts Supabase on Podman and serves the
      functions; `down` stops them and keeps the data ([local.md](../docs/local.md))
- [x] A smoke check over HTTP against a running local center, owner invite included
- [x] A realtime row-level security check
- [x] A deploy guide for your own Supabase project ([deploy.md](../docs/deploy.md))
- [x] Your own server: Supabase's self-hosting setup in Docker with Caddy ([server.md](../docs/server.md))
- [ ] Planned: the real deploy and both phones joining it (famic-experience plan, P3)

## Open work

Workspace plan: `draft/famic/famic-family-center/` and the famic-experience plan.
