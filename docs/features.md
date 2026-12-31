# What the family center has

One checklist of what the center and `ffc` do today, grouped by area. `[x]` is built, `[ ]` is not.
Each line links to where it is written up. The per-package notes hold the detail:
[center](../packages/center/notes/center.md), [ffc](../packages/ffc-cli/notes/README.md),
[Supabase host](../apps/family-center/notes/README.md), [crypto](../packages/crypto/notes/protocol.md).

## Setting one up

- [x] A step-by-step setup guide for beginners, from no Supabase account or server to the owner invite ([setup.md](setup.md))
- [x] The setup turns off Realtime "Allow public access" on a Supabase project through the API, or prints the dashboard link and waits ([setup.md](setup.md))
- [x] With no Supabase account or project, the setup prints the sign-up and create-project links with the region and password advice ([setup.md](setup.md))
- [x] The database password is tried against the project right after the question, with three tries ([setup.md](setup.md))
- [x] Before the "how phones reach it" question, the setup says Cloudflare Tunnel needs a domain on Cloudflare ([setup.md](setup.md))
- [x] The setup asks if you have a call relay (TURN) for a Supabase project and sets its host and secret, kept on reruns ([setup.md](setup.md#calls-on-a-supabase-center))
- [x] One install line that installs Bun, downloads the latest release, checks its sha256 and runs `ffc` ([README](../README.md#set-one-up))
- [x] Three targets: a Supabase project, this machine (Docker), or a VPS over SSH ([README](../README.md#set-one-up), [ffc](../packages/ffc-cli/README.md))
- [x] This machine can be reached by its own address with Caddy and Let's Encrypt (a free `<ip>.sslip.io` name works), a Cloudflare Tunnel, or a Tailscale Funnel ([server guide](../apps/family-center/docs/server.md))
- [x] Updating is running the same line again; the center's keys stay, so every phone stays joined ([README](../README.md#update))
- [x] Ends with the owner invite as a QR code and a link ([ffc notes](../packages/ffc-cli/notes/README.md))
- [x] The install line is the only way to set up or update a center: no `ffc deploy`, `local-keys` or flags except `--dry-run` ([ffc](../packages/ffc-cli/README.md))
- [x] Contributors run `bun run dev deploy --local` against `supabase start`; it isn't in the release ([local.md](../apps/family-center/docs/local.md))
- [x] `--dry-run` prints the questions, checks and commands without changing anything ([README](../README.md#set-one-up))
- [x] A local stack on the Mac with a smoke check and a realtime row-level security check ([local guide](../apps/family-center/docs/local.md))
- [x] Releases: `scripts/release.sh`, a release workflow, a tarball with its `.sha256` ([ARCHITECTURE](../ARCHITECTURE.md#deploy-targets))
- [x] The lite center for servers under 1.5 GB of memory: one process with Postgres, Caddy and coturn from apt, no Docker; fits 512 MB ([server guide](../apps/family-center/docs/server.md#the-lite-center), [capacity](../apps/family-center/docs/capacity.md#the-lite-center-fits))
- [x] The lite center is reached the same ways as the full stack: Caddy with a public IP, a Cloudflare Tunnel or a Tailscale Funnel behind a router (calls connect directly there, with no relay) ([server guide](../apps/family-center/docs/server.md#the-lite-center))
- [x] `ffc` picks lite or full from memory, CPUs, free disk and architecture, keeps the edition on updates, refuses full under 1 GB; `--edition lite|full` ([ffc](../packages/ffc-cli/README.md))
- [x] Lite updates dump the database first and roll back to the previous release when `/health` doesn't answer in 30 s; the newest 3 releases stay ([server guide](../apps/family-center/docs/server.md#the-lite-center))
- [x] A separate lite release: `lite-v*` tags, a binary per Linux architecture with its `.sha256`, and `lite.json` on `lite-latest` ([ARCHITECTURE](../ARCHITECTURE.md#deploy-targets))
- [ ] Planned: moving a center between lite and full, and the load test on a real 512 MB box ([center-lite notes](../apps/center-lite/notes/README.md))
- [ ] Planned: the hosted run end to end, with the owner invite made by the setup token ([ffc notes](../packages/ffc-cli/notes/README.md))

## The descriptor

- [x] A signed descriptor at `/.well-known/famic-center` (also `/famic-center`, for hosts that can't serve a dot path) with the center id, public key, API and realtime addresses ([ARCHITECTURE](../ARCHITECTURE.md#how-a-device-reaches-a-center))
- [x] Capabilities listed in it: `calls:turn`, `attachments`, `gifs`, `linkPreviews`, `directory`, `envelopes:ack` ([center notes](../packages/center/notes/center.md#the-descriptor))
- [x] Sign-up mode (`open` or `invite`), single or multi family, the minimum client version, the protocol range and the upload limit ([center notes](../packages/center/notes/center.md#the-descriptor))
- [x] The Google client IDs it accepts, left out when Google sign-in is off ([center notes](../packages/center/notes/center.md#google-sign-in))
- [x] The Supabase region, which devices send as `x-region` so each function runs next to the database ([deploy guide](../apps/family-center/docs/deploy.md), [ARCHITECTURE](../ARCHITECTURE.md#how-a-device-reaches-a-center))
- [x] An app older than the center's minimum version gets a 426 ([center notes](../packages/center/notes/center.md#the-descriptor))
- [x] The release version is reported as the center version ([center notes](../packages/center/notes/center.md#the-descriptor))

## Accounts

- [x] Members join with Google only: sign-up and login with a username and password answer 403 `google-only` ([center notes](../packages/center/notes/center.md#google-sign-in))
- [x] Sign in with Google: the member is found by the Google account, never by email ([center notes](../packages/center/notes/center.md#google-sign-in))
- [x] Set or remove the avatar, edit the profile ([center notes](../packages/center/notes/center.md))
- [x] Export your data; delete the account with a fresh Google token ([center notes](../packages/center/notes/center.md#google-sign-in))
- [x] `GET /me` says where you stand with a family (`membership`: pending, accepted, rejected, removed, left, family_deleted or none); an ended session answers 401 with that reason as its code ([center notes](../packages/center/notes/center.md#why-access-ended))
- [x] An invite lookup reads valid, `invite-used` or `invite-expired` ([center notes](../packages/center/notes/center.md#why-access-ended))
- [x] A backup key per account, stored for the phone's encrypted backup ([center notes](../packages/center/notes/center.md))
- [x] Accept the terms: the policy version an account agreed to ([center notes](../packages/center/notes/center.md))
- [x] Last seen and presence ([center notes](../packages/center/notes/center.md))

## Devices

- [x] Register a device with its public keys and prekeys; replace the signed prekey ([center notes](../packages/center/notes/center.md))
- [x] A device is sent `prekeys-low` when a handout leaves it with 5 one-time prekeys, and again at 0, so it uploads more before running dry ([center notes](../packages/center/notes/center.md))
- [x] Rename a device, store its details, and set its push token ([center notes](../packages/center/notes/center.md))
- [x] A directory of members with key bundles and avatars ([center notes](../packages/center/notes/center.md))
- [x] `GET /v1/directory`: the family list, the active family's members and its devices in one request ([center notes](../packages/center/notes/center.md#speed-on-supabase))
- [x] Link a browser: a request the phone approves, followed over events ([center notes](../packages/center/notes/center.md))
- [x] A family's device list for admins and members ([center notes](../packages/center/notes/center.md))

## Families, invites and roles

- [x] One family per center and per account ([center notes](../packages/center/notes/center.md))
- [x] Create a family; read and change its name and currency; the owner deletes it ([center notes](../packages/center/notes/center.md))
- [x] Roles: admin, member and child account, with one member marked as the owner; a child can't change money ([center notes](../packages/center/notes/center.md))
- [x] List members, change a role, remove a member; the owner hands over to another adult ([center notes](../packages/center/notes/center.md))
- [x] Invites: single use, valid for a week, created, listed and revoked by an admin ([center notes](../packages/center/notes/center.md))
- [x] Email-locked invites: a Google account with that email joins at once, any other account gets 403 `invite-email` and the invite stays live ([center notes](../packages/center/notes/center.md#google-sign-in))
- [x] Invite preview that names the family before joining ([README](../README.md))
- [x] Relationships between members (a label per pair) ([center notes](../packages/center/notes/center.md))
- [x] Sharing policies, access, birthdates and the link requests that ask for them ([center notes](../packages/center/notes/center.md))
- [x] Family-wide media rules (photos, video, voice, files, GIFs, locations, contacts), enforced from the push hint ([crypto notes](../packages/crypto/notes/protocol.md))
- [x] A sync feed for the family's shared lists and money ([center notes](../packages/center/notes/center.md))
- [x] Expenses and todos routes (wallets, categories, budgets, recurrences, settlements, lists), kept for older apps ([center notes](../packages/center/notes/center.md))

## Messages, live updates and push

- [x] Encrypted envelopes: send, fetch, count and acknowledge. The center can't read them ([ARCHITECTURE](../ARCHITECTURE.md#what-a-family-center-is))
- [x] Attachments encrypted by the sender, within the upload cap; uploads are written to disk as they arrive and downloads stream from disk on a server, and a cap on uploads in flight answers 503 past it ([center notes](../packages/center/notes/center.md))
- [x] A realtime token (valid for an hour) and channel; realtime only nudges a device to fetch ([ARCHITECTURE](../ARCHITECTURE.md#how-a-device-reaches-a-center))
- [x] `POST /envelopes/pull { ack }` acknowledges and returns the next page in one request, and `POST /envelopes` takes an `ack` list, so a delivered receipt carries the ack ([center notes](../packages/center/notes/center.md#speed-on-supabase))
- [x] `GET /calls/ice-servers` gives a member the ICE servers for a call: Cloudflare's public STUN, plus a 12-hour TURN login when the center runs coturn ([center notes](../packages/center/notes/center.md))
- [x] "This machine" runs coturn beside Caddy for calls, and the TURN ports are open ([ffc](../packages/ffc-cli/README.md))
- [x] `FAMIC_TURN_HOST` points a center at a TURN server that runs on another machine, such as one beside a Supabase project ([deploy guide](../apps/family-center/docs/deploy.md))
- [x] `/ws` answers a ping with a pong, for the app's liveness check ([center notes](../packages/center/notes/center.md))
- [x] Typing and "has this chat open" hints, passed to open sockets of family members and never stored ([center notes](../packages/center/notes/center.md))
- [x] Removing a member, leaving, or deleting the family ends the member's sessions and devices on the center at once, so their phone drops to local mode ([center notes](../packages/center/notes/center.md))
- [x] Push without Firebase: a device registers its push gateway and a sealed handle, and the center asks the gateway for a wake with no text; no Firebase key on the center ([center notes](../packages/center/notes/center.md#how-it-works))
- [x] A wake push past 20 in 10 minutes from one sender goes out without the wake ([center notes](../packages/center/notes/center.md#rate-limits))
- [x] GIF search and link previews through the center ([center notes](../packages/center/notes/center.md))

## Limits and lockouts

- [x] Per-address, per-user and per-device rate limits, counted in Postgres, answered with 429 and `Retry-After` ([center notes](../packages/center/notes/center.md#rate-limits))
- [x] Sign-in lockouts per username (5 in 15 minutes, 20 a day), per address and for the whole center ([center notes](../packages/center/notes/center.md#rate-limits))
- [x] Invite-miss lockouts per address and for the whole center ([center notes](../packages/center/notes/center.md#rate-limits))
- [x] Operator password lockouts ([center notes](../packages/center/notes/center.md#rate-limits))
- [x] `TRUST_PROXY` set by `ffc` for each target, so the caller's address is read from the right header ([center notes](../packages/center/notes/center.md#rate-limits))

## Cleanup jobs

- [x] `famic-purge` every minute: old unfinished sessions, expired invites and link requests, finished rate-limit rows, last-seen rows older than 30 days, and realtime device messages older than 5 minutes ([center notes](../packages/center/notes/center.md#cleanup-jobs))
- [x] `famic-trim-cron-log` daily at 03:15: keeps one day of pg_cron's run log ([center notes](../packages/center/notes/center.md#cleanup-jobs))
- [x] `famic-retention` daily at 03:30: envelopes nobody collected after the `retentionDays` setting (7 by default), attachments after 30 days, applied sync ops after 30 days ([center notes](../packages/center/notes/center.md#cleanup-jobs))
- [x] The lite center runs the retention pass daily and the purge hourly from timers in its process ([center notes](../packages/center/notes/center.md#cleanup-jobs))
- [x] The owner's "retention days" setting sets how long undelivered envelopes are kept; the "maximum members" setting makes a full family answer 403 `family-full` ([center notes](../packages/center/notes/center.md#cleanup-jobs))

## Speed on Supabase

- [x] One `api` function serves every path, so an app warms one function instead of four or five; only `famic-center` (the descriptor) and `invites` (the invite preview) stay as their own functions, and an update deletes the 16 older ones ([Supabase host notes](../apps/family-center/notes/README.md))
- [x] At most two database connections per function instance, closed after 20 idle seconds, and `ffc` points the functions at the project's transaction pooler ([deploy guide](../apps/family-center/docs/deploy.md#secrets))
- [x] A read reuses the session it checked for 30 seconds; a write always checks it again ([center notes](../packages/center/notes/center.md#speed-on-supabase))
- [x] A send's realtime messages go out in one statement, and the waiting cap is counted at most once a minute per device ([center notes](../packages/center/notes/center.md#speed-on-supabase))
- [x] Rate-limit counters in an unlogged table, and indexes on the foreign keys that device and account removal go through ([center notes](../packages/center/notes/center.md#speed-on-supabase))

## Admin

- [x] An admin API: meta, setup, claim, operator session, settings, health, usage, audit, families ([center notes](../packages/center/notes/center.md))
- [x] Settings: name, icon, accent, sign-up mode, who creates families, attachments, upload cap, allowed browser origins, GIFs, link previews ([center notes](../packages/center/notes/center.md))
- [x] Admin writes need the `X-Famic-Admin: 1` header, so only the panel's origins can make them ([center notes](../packages/center/notes/center.md))
- [ ] Planned: admin by role on the member's session, then the operator token goes ([center notes](../packages/center/notes/center.md))

## Crypto and shared contracts

- [x] Key checks, the center's Ed25519 key and descriptor signature, link sealing, attachment limits, push hints ([crypto notes](../packages/crypto/notes/protocol.md))
- [x] Split, budget, summary, recurrence and relationship math shared with the apps ([ARCHITECTURE](../ARCHITECTURE.md#contract-copies))
- [x] A test that pins each contract copy, so the two repos can't drift ([ARCHITECTURE](../ARCHITECTURE.md#contract-copies))
