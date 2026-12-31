# Architecture

## What a family center is

A family center is the server one family's Famic apps use. It stores encrypted message envelopes until each device collects them, the family's members and invites, attachments (encrypted by the sender), sharing policies and push tokens. The apps live in the private famic repo. This repo has no code from it and famic has none from this repo, apart from the contract copies listed below.

The center can't read messages. Encryption (X3DH, the double ratchet, backups) runs only on the devices. What the center does see: who is in the family, which devices exist and their public keys, when envelopes are sent and to whom, attachment sizes, and the coarse push hint a device sends next to a batch ("photo", "message"), which it uses for content-free notifications and the family's media rules.

## Packages

| Folder               | What it is                                                                                                                               |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/center`    | `@famic/center`: the API routes, services, per-host drivers, the Drizzle schema and migrations                                           |
| `packages/crypto`    | `@famic/crypto`: the key checks, the center's own key and descriptor signature, link sealing, media rules and push hints only            |
| `packages/shared`    | `@famic/shared`: the center contracts (descriptor, admin, control, gateway, realtime, join links) and the split, budget and summary math |
| `packages/ffc-cli`   | `ffc`, the setup and update command                                                                                                      |
| `packages/tsconfig`  | `@famic/tsconfig`: the TypeScript bases                                                                                                  |
| `apps/family-center` | The Supabase host: one Edge Function per API path, the SQL migrations, `supabase/config.jsonc`, the local and smoke scripts              |
| `apps/center-lite`   | The lite host: the whole core in one Bun process on Postgres, compiled per Linux architecture, for servers under 1.5 GB of memory        |

The same routes serve every host. What changes per host is a driver: where files go, how a nudge is published, how push leaves.

## How a device reaches a center

1. The owner's invite is a link: `https://famic.axonpack.dev/join?f=<code>&i=<invite>`. `f` is the center's API URL in base64url, `i` the invite (`joinUrl` in `packages/shared/src/center/join-link.util.ts`).
2. The device reads `GET <api>/.well-known/famic-center`, the signed descriptor. It holds `endpoints.api` (HTTPS) and `endpoints.realtime` (`ws`, or `supabase` with its anon key). The signature is Ed25519 over the canonical JSON of the rest, with the center's own key. On a Supabase project it also holds `endpoints.region`, the region the database is in; devices send it as the `x-region` header so each function runs in that region instead of the one nearest the caller. It also lists `googleClientIds` when the center takes Google sign-in; the app uses Google there only when its own client ID is in the list.
3. Realtime only nudges a device to fetch. The center signs a short-lived ES256 token for it.
4. Push never touches Firebase here. A device seals its FCM token at famic's push gateway and registers the gateway's URL and the sealed handle; the center posts the handle to `<gateway>/wake`, which sends a silent push with no text.

## Deploy targets

`curl -fsSL https://famic.axonpack.dev/install.sh | bash` installs Bun, downloads the latest release tarball into `~/famic-center/releases/<version>` (with `~/famic-center/current` pointing at it) and starts `ffc` from it. `ffc` asks where the center runs:

- **A Supabase project.** It deploys the Edge Functions and migrations with the Supabase CLI.
- **This machine.** Supabase's self-hosting stack in Docker, reached through Caddy with a Let's Encrypt certificate (public IP), a Cloudflare Tunnel or Tailscale Funnel.
- **A VPS over SSH.** It runs the same install line on the server.

On a Linux server with less than 1.5 GB of memory, "this machine" is the lite center instead: `apps/center-lite` compiled into one program, with Postgres, Caddy and coturn from apt, run by systemd. `install.sh` makes that choice before it downloads, from `/proc/meminfo`, so the SSH path decides by the server's own memory. Its realtime is the core's `/ws` socket (`endpoints.realtime.kind: "ws"`), so it needs no realtime key. Details: [server.md](apps/family-center/docs/server.md#the-lite-center).

Running the install line again updates the center. `scripts/release.sh <version>` bumps `ffc-cli`, tags `v<version>` and pushes. The release workflow then runs the checks, builds `famic-family-center-<version>.tar.gz` and its `.sha256` with `scripts/pack.sh`, and publishes the GitHub release with them. `pack.sh` stamps the version into the function bundles (`FAMIC_VERSION`, read by `build.ts`), so the descriptor and the admin API report the release's version; from a checkout they report the `@famic/center` package version. The install line is the only way to get the center; there is no package or image.

The lite center has its own release. `scripts/release.sh <version> --lite` bumps `apps/center-lite`, tags `lite-v<version>` and pushes. `release-lite.yml` runs the same checks, builds with `apps/center-lite/build.ts` and publishes, without taking over `/releases/latest`:

| Asset                                             | What it is                                   |
| ------------------------------------------------- | -------------------------------------------- |
| `famic-center-lite-<version>-linux-<arch>`        | The program, Bun inside, migrations embedded |
| `famic-center-lite-<version>-linux-<arch>.tar.gz` | The program and `ffc.js`, for `install.sh`   |
| `.sha256` beside each                             | Its checksum                                 |

It then uploads `lite.json` (the version, the tag and each program's name and sha256) to the fixed release `lite-latest`, which `install.sh` and `ffc` read with a plain download.

The tarball holds what `bun ffc.js` needs to deploy every target, with no checkout and no `bun install`:

| Path                                  | What it is                                     |
| ------------------------------------- | ---------------------------------------------- |
| `ffc.js`                              | The CLI in one file (`bun build --target bun`) |
| `supabase/config.jsonc`               | The Supabase project config                    |
| `supabase/migrations/*.sql`           | The center's own migrations                    |
| `supabase/functions/<name>/bundle.js` | The functions, bundled by `build.ts`           |
| `drizzle/*.sql`                       | `@famic/center`'s generated migrations         |

The SQL `ffc` runs after the migrations is inside `ffc.js`. `ffc` finds `supabase/` next to itself, and skips bundling because a release has no `build.ts`. From a checkout it bundles the functions first.

## Realtime key trust

Realtime accepts a token only when it trusts the center's ES256 key.

- **Self-hosted** (this machine, VPS): the compose override sets `API_JWT_JWKS` on the realtime service from `FAMIC_REALTIME_JWKS` in `.env`, the public half of the center's key plus the HS256 secret of the anon key (`packages/ffc-cli/src/server-files.util.ts`).
- **Supabase project:** `ffc` imports the key into the project's auth signing keys through the Management API, and skips it when the key is already there (`packages/ffc-cli/src/hosted-key.util.ts`).
- **Local stack** (`supabase start`): the key is listed in `supabase/.local-signing-keys.json` (`packages/ffc-cli/src/local-keys.util.ts`).

## Contract copies

The center and the apps each keep their own copy of these files. Paths are the same in famic unless noted. When one side changes, change the other side the same way.

| This repo                                                          | famic                                                                |
| ------------------------------------------------------------------ | -------------------------------------------------------------------- |
| `packages/crypto/src/encoding.util.ts`                             | same                                                                 |
| `packages/crypto/src/kdf.util.ts`                                  | same                                                                 |
| `packages/crypto/src/keys.util.ts`                                 | same                                                                 |
| `packages/crypto/src/center.util.ts`                               | same                                                                 |
| `packages/crypto/src/link-seal.util.ts`                            | same                                                                 |
| `packages/crypto/src/attachment.util.ts` (the limits only)         | same (with the file encryption)                                      |
| `packages/crypto/src/media-rules.util.ts` (no `attachmentRefusal`) | same                                                                 |
| `packages/crypto/src/push-hint.util.ts` (no `pushHintOf`)          | same                                                                 |
| `packages/crypto/src/payload/insight-category.util.ts`             | same                                                                 |
| `packages/crypto/src/conversation.util.ts`                         | `directConversationId` in `packages/crypto/src/payload/wire.util.ts` |
| `packages/shared/src/split.util.ts`                                | same                                                                 |
| `packages/shared/src/parts.util.ts`                                | same                                                                 |
| `packages/shared/src/budget.util.ts`                               | same                                                                 |
| `packages/shared/src/summary.util.ts`                              | same                                                                 |
| `packages/shared/src/recurrence.util.ts`                           | same                                                                 |
| `packages/shared/src/repeat.util.ts`                               | same                                                                 |
| `packages/shared/src/relationship.util.ts`                         | same                                                                 |
| `packages/shared/src/center/admin-api.type.ts`                     | same                                                                 |
| `packages/shared/src/center/descriptor.type.ts`                    | same                                                                 |
| `packages/shared/src/center/calls.type.ts`                         | same                                                                 |
| `packages/shared/src/center/directory.type.ts`                     | same                                                                 |
| `packages/shared/src/center/push-gateway.type.ts`                  | same                                                                 |
| `packages/shared/src/center/realtime.type.ts`                      | same                                                                 |
| `packages/shared/src/center/join-link.util.ts`                     | same                                                                 |
| `packages/shared/src/center/reserved-name.util.ts`                 | same                                                                 |

`packages/shared/src/__tests__/contract-copies.test.ts`, the same file in both repos, pins a hash of each full copy and the values of the partial ones, so a change on one side fails the tests until the other side matches.

`packages/shared/src/center/control-api.type.ts` exists only here.

## Versioning

Families run their own centers and update them when they choose, so an older center has to keep working with a newer app. Change a contract only in a backward-compatible way: add optional fields, accept the old shape, and raise `protocol.max` in the descriptor instead of changing what an existing version means.
