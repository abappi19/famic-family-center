# Run the family center locally

Supabase runs on your Mac in Podman containers, and the center runs as Edge Functions on top of it, one per API path. Nothing touches supabase.com.

## Start

1. Make sure the Podman machine has at least 8 GB of memory: `podman machine set --memory 8192` (needs `podman machine stop` first).
2. Install the Supabase CLI: `brew install supabase/tap/supabase`.
3. Run `apps/family-center/scripts/local.sh up`. The first run pulls the images and takes a few minutes.

The script starts the Podman machine if needed, sets `DOCKER_HOST` for the Podman socket, runs `supabase start`, bundles the functions (`build.ts`) and serves them in the background (log in `.local-functions.log`).

## URLs

| What       | URL                                                     |
| ---------- | ------------------------------------------------------- |
| API        | http://127.0.0.1:54321                                  |
| Studio     | http://127.0.0.1:54323                                  |
| Database   | postgresql://postgres:postgres@127.0.0.1:54322/postgres |
| Center API | http://127.0.0.1:54321/functions/v1                     |
| Health     | http://127.0.0.1:54321/functions/v1/health              |
| Descriptor | http://127.0.0.1:54321/functions/v1/famic-center        |

The app's paths sit under the center API unchanged, for example `/functions/v1/auth/login`. How the functions are laid out and how to add one is in [supabase/functions/README.md](../supabase/functions/README.md). Keys for the API are printed by `supabase status` (run it from `apps/family-center`).

## Stop

`scripts/local.sh down` stops the functions and the containers. The database keeps its data.

## Reset

Run `supabase db reset` from `apps/family-center` to rebuild the database from the migrations. To wipe everything, run `supabase stop --no-backup`.

## Deploy the center onto it

`node packages/ffc-cli/src/cli.ts deploy --local` from the repo root (or `ffc deploy --local` once installed) runs the same steps as a real deploy against this stack: it pushes the app migrations and the Supabase ones, writes the center's secrets to `.local-secrets.env`, bundles the functions and restarts them with those secrets, stores the cron settings, creates the attachments bucket, then reserves the owner invite and prints its link and QR code. Add `--dry-run` to see the commands first. See [deploy.md](deploy.md).

## Realtime key

The stack trusts a realtime token only if its signing key is listed in `supabase/.local-signing-keys.json`. `scripts/local.sh up` makes that file from the key in `.local-secrets.env` before it starts the stack. Realtime reads that file only when `supabase start` creates its container, so a stack started with another key (from another checkout, or before the key existed) refuses the center's tokens. `ffc deploy --local` checks this with a test join and, when realtime refuses the key, restarts the stack itself (`supabase stop`, then `start`; the data is kept).

`node scripts/test-realtime-rls.mjs` joins private topics with a token signed by that key and checks the policies: a device can join its own `d:` topic but not another's, and only an active member can join `f:`.

## Notes

- Analytics and the mail server are off in `supabase/config.jsonc`. Storage and Studio are on.
- `scripts/local.sh status` shows what is running.
