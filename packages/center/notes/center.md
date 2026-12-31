# Family center server

Connected to: every phone area that needs a server (account,
messaging, family,
sharing, linked-devices,
centers), the web console,
[family-center](../../../apps/family-center/notes/README.md) (the Supabase host) and
[ffc-cli](../../ffc-cli/notes/README.md) (the deploy) and
[center-lite](../../../apps/center-lite/notes/README.md) (the one-process host).

- [x] A signed descriptor at `/.well-known/famic-center` with the API and realtime addresses
- [x] Accounts: Google sign-in, sign out, avatar, export, a backup key, your own sharing policy
- [x] Google sign-in: `POST /auth/google` creates the member from a Google ID token, and
      `PUT /me/google` links Google to an account that has none. Off until famic's client ID is set
- [x] Devices: register, keys and prekeys, push token, name, details, and the user directory with
      key bundles and avatars
- [x] Encrypted envelopes: send, fetch, count and acknowledge; deleted after delivery, or when an
      undelivered one is older than the `retentionDays` setting (1 to 365, 7 by default)
- [x] Member limit: a family with the `maxMembers` setting's number of active members (50 by
      default, 1 to 500) refuses another through an invite, an approval or a locked invite, with
      403 `family-full`; waiting members don't count
- [x] Live updates: a realtime token and channel, presence and last seen
- [x] The `/ws` socket answers `{ type: "ping" }` with `{ type: "pong" }` once it has signed in, for
      the app's liveness check
- [x] Families: the one family, members and roles, invites (single use, a week, optionally locked
      to an email), the owner handover, relationships, family devices, and a sync feed
- [x] Attachments: encrypted uploads and downloads, within the center's upload cap. A files driver
      with `open` (local files) streams a download from disk instead of reading it whole, and one
      with `putStream` (local files) writes an upload to disk as it arrives, counting bytes against
      the cap and dropping the file past it; an upload no longer peaks at about twice its size in
      memory (52 MB measured: 111 MB growth before, 27 MB after). Supabase Storage still reads it whole
- [x] `FAMIC_UPLOADS=off` turns attachments off and `FAMIC_UPLOAD_CAP=<MB>` lowers the upload cap (it can't raise the owner's setting); the lite install sets both from the wizard's answers
- [x] `maxUploadsInFlight` (a runtime option, 2 on lite): past it an upload gets 503 with
      `retry-after: 5`, so a small server never holds more than that many in memory
- [x] GIF search and link previews, both through the center
- [x] Calls: `GET /calls/ice-servers` gives a signed-in member the ICE servers for a call. With
      `FAMIC_TURN_SECRET` set (a server with Caddy, where `ffc` runs coturn beside the stack) it
      adds a TURN login for `turn:<host>:3478` over UDP and TCP (`<host>` is `FAMIC_TURN_HOST`, or the
      public URL's host), valid 12 hours, and the descriptor
      lists `calls:turn`. Without it, Cloudflare's public STUN server only. 10 a minute per device
- [x] Sharing: policies, access, birthdates and link requests
- [x] Push without Firebase: each device registers its push gateway and a sealed handle, and the
      center asks that gateway to wake it, with no text; a dead handle is dropped
- [x] Admin API: setup, claim, operator session, settings, health, usage, audit, meta, the owner
      invite
- [x] A member who is removed or leaves, and every other member of a deleted family, loses their
      sessions and devices on this center at once: the next request is a 401, open sockets hear
      `signed-out`, and the phone drops to local mode. The account stays, so an invite can bring
      them back
- [x] Expenses and todos routes (kept; the phones now hold these and share them as encrypted
      list-ops)
- [x] Rate limits counted in Postgres on every host, with lockouts for sign-in, invite and
      operator password guessing
- [x] `DATABASE_POOL` sets the Postgres pool size (lite uses 3); unset keeps postgres.js's 10
- [x] Drivers per host: files (local, storage, none), key-value (memory, Postgres), publish (Bun,
      realtime, none), push (wake through the device's gateway), image (Bun, passthrough)
- [ ] Planned: admin by role on the member's session, owner-only admin grants, and no slug route
      (famic-experience plan, P4); then the operator token and its tables go (famic-experience plan, P8)

## How it works

The same routes serve both hosts. What differs per host is a driver: where files go, how a
message is published to the phones. The center never sees message text, and a push carries none.

## Push

A center holds no Firebase key and never calls FCM. A device seals its FCM token at famic's push
gateway (a stateless Worker in the famic repo) and registers `{ gateway, handle }` with
`PUT /devices/:id/push-token`; the center stores `<gateway>#<handle>` in `devices.push_token`. To
wake it, the center posts `{ handle }` to `<gateway>/wake` (`drivers/push/wake-push.driver.ts`).
The gateway sends a data-only push, and the app pulls and shows the notification itself.

- Who gets a wake is the push mode rule in `services/push/push-message.util.ts`: a batch marked
  `wake` (sharing requests, calls) wakes every phone in every mode; otherwise Off gets nothing,
  Show wakes on `notify`, Hide on a hint that would show. Browsers never get `wake` batches or
  their own sends.
- One retry after a second for a network error or a 5xx; a 4xx is final. 410 means the token is
  dead, so the registration is cleared.
- The gateway must be `https` with a public host name (no IP literal, localhost, port or
  credentials), since the center fetches it.
- An older app that still sends `pushToken` (a raw FCM token) gets 200 and nothing stored, so it
  gets no push while closed. Rows from before still holding a raw token are never sent to.
- The wire types are `packages/shared/src/center/push-gateway.type.ts`, a contract copy.

## The descriptor

`GET /.well-known/famic-center` (and `/famic-center`, for a host whose function names can't start
with a dot) returns one signed document. The signature is Ed25519 over its canonical JSON.

- `push:gateway` is still a valid capability in the type so an older center or app parses, but this center no longer sends it.
- `capabilities` lists what the owner has on: `attachments`, `gifs` (a key is set)
  and `linkPreviews`, plus `calls:turn` when the center runs coturn. `directory` and
  `envelopes:ack` say the center has the combined calls below; an app uses them only then.
- `signup` (`open` or `invite`), `families` (`single` or `multi`), `protocol` (`min` and `max`),
  `minClientVersion` and `limits.maxUploadBytes`.
- `endpoints.region` on a Supabase project: the database's region. Devices send it back as
  `x-region`, so each function runs next to the database.
- `googleClientIds` when Google sign-in is on.

A client older than `minClientVersion` gets a 426.

## Cleanup jobs

Two `pg_cron` jobs run on the Supabase host (`famic.purge` and `famic.ping_retention`):

- `famic-purge`, every minute: deletes unfinished sessions older than 10 minutes, expired invites
  and link requests, finished rate-limit rows, last-seen rows older than 30 days, and the realtime
  device messages older than 5 minutes.
- `famic-trim-cron-log`, daily at 03:15: deletes pg_cron's run log older than a day. The purge
  alone logs 1,440 runs a day, and pg_cron never deletes them.
- `famic-retention`, daily at 03:30: calls `POST /internal/retention` with the cron secret. The
  pass deletes envelopes nobody collected after 7 days, attachments after 30 days and applied sync
  ops after 30 days, and logs the run for the admin health page. Without the secret the route
  answers 404.

The lite center has no `pg_cron`. It runs the retention pass at start and then daily, and
`runPurge` (`services/purge.service.ts`, the same deletes as `famic.purge()` minus the rate-limit
and realtime rows, which it doesn't have) hourly, from timers in its process.

The owner's `retentionDays` and `maxMembers` settings can be saved but nothing reads them yet: the
windows above are fixed.

## Speed on Supabase

On the local stack, round trips cost more than the SQL itself, so these cut requests and statements:

- `GET /v1/directory` returns what `GET /families`, `GET /families/:id` and
  `GET /families/:id/devices` return, in the shape the `family-changed` event carries; only
  `families` for someone with no active family.
- `POST /envelopes/pull { ack? }` acknowledges `ack`, then answers like `GET /envelopes`. A pull of
  n pages costs n + 1 requests instead of 2n. `POST /envelopes` takes an optional `ack` list too,
  acknowledged before the send.
- A `GET` reuses the session this process read for its token within 30 seconds
  (`SESSION_CACHE_MS`). Any other method reads it again and drops that person's copies, so a
  sign-out or a removed device takes effect at once in the same process, and within 30 seconds in
  another.
- A send's realtime messages go out in one `realtime.send` statement over all its devices
  (`publishMany` on the publish driver). The waiting cap (5,000 a device, 1,000 a sender) is counted
  at most once a minute per device, per process, so it may apply up to a minute late.
- Realtime tokens last an hour. A signed-out or removed device hears `signed-out` at once, but could
  rejoin its topics until its token runs out.
- On an Edge Function each instance keeps at most two database connections and closes them after
  20 idle seconds. `rate_limits` is an unlogged table: losing its counters in a crash is harmless.

## Google sign-in

The app gets a Google ID token from Android's Credential Manager and sends it to the center, which
checks it offline against Google's published keys (`src/services/google-token.service.ts`, sharing
the key cache in `jwks.service.ts` with the phone check). The token must:

- be signed RS256 by a current Google key;
- have an `aud` in the accepted client IDs and an `iss` of `https://accounts.google.com` or
  `accounts.google.com`;
- be unexpired and issued no more than 10 minutes ago;
- carry `email_verified: true`;
- carry the nonce `famic1.<centerId>.<random>` with this center's id.

Every center accepts the same client ID, so without the nonce a token sent to one center would
work at another. A center refuses a nonce that names a different center and remembers each nonce
it accepts for 10 minutes, through the kv driver, so a token works once. The app asks Google for a
fresh token on every call.

The accepted client IDs are `GOOGLE_CLIENT_ID` in `google-token.service.ts`, famic's Web client
in the `famic-app` project (`507300163467-70au93aqg160mvihnav2kvpqn5oul5bn.apps.googleusercontent.com`,
public, not a secret). A fork with its own client sets `GOOGLE_CLIENT_IDS` (comma-separated)
instead. `GOOGLE_CLIENT_IDS=,` (an empty list) turns Google sign-in off: it answers 403, and the
descriptor leaves out `googleClientIds`.

- `POST /auth/google { idToken, invite?, adult?, policyVersion? }` returns `{ token, user }`. The
  member is found by the Google account's `sub`, never by email. With no member yet, one is made
  from the token: its full name, the email, and a random username nobody sees or types. Making one
  follows the center's sign-up setting: on an invite-only center it needs a live invite, and an
  invite locked to an email counts only for that email.
- `PUT /me/google { idToken }` links Google to the signed-in account and returns `{ user }`. 409
  when another account here has that Google account or its email, without saying which. There's no
  unlink.
- `POST /families/:id/invites { email? }` locks the invite to that email (stored lowercase; the
  admin sees it in the invite list). The preview says only `emailLocked: true`. The Google account
  with that email joins at once, as an active member, with no approval. Any other account gets 403
  with `code: 'invite-email'` before the invite is used, so the invite stays live and the 403 doesn't
  count toward the invite lockouts.

- `DELETE /me { idToken }` takes a fresh Google ID token, with the same checks. It must come from
  the Google account linked here. A bad token is a 403, not a 401, so the app doesn't take it as a
  signed-out session.
- `POST /auth/signup` and `POST /auth/login` answer 403 `{ error: 'Sign in with Google to join this
  family', code: 'google-only' }` for any body. There is no password sign-in, no password change
  and no phone verification.

The center stores the `sub` and email only for members who use Google, and an invite's address
until it's used, revoked or expired. `/me` and the export show your own email. Other members never
see it. Deleting the account clears both.

## Why access ended

- `GET /me` returns `membership: { status, familyId, at }`. `status` is `pending` (a join request
  waits), `accepted`, `rejected` (an admin declined the request; the person keeps their session),
  `removed`, `left`, `family_deleted` or `none`. `at` is when the last four happened, else null.
  The last four are read from `access_notices`, one row per person, only while they have no family;
  joining again overwrites them. Purge deletes them after 30 days.
- A session ended by leaving a family (removed by an admin, left, or the family deleted) answers
  401 `{ error, code }` with `code` `removed`, `left` or `family_deleted`, found by the token's
  hash in the notice. A rejected request ends no session.
- The realtime `signed-out` message carries the same `reason` (`removed`, `left`, `family_deleted`)
  and the socket closes with code 4401 and the reason as its text. A plain sign-out has no reason.
- `GET /invites/:code` returns `{ status: 'valid', family: { id, name, memberCount }, inviter: {
  fullName, avatar, avatarHash }, expiresAt }`, plus `emailLocked: true` for a locked invite and never
  the address; otherwise 404 with `code`
  `invite-used` or `invite-expired` (also for a code that never existed). A used invite stays in
  `family_invites` with `used_at` until it expires.

## Rate limits

Every limit is one line in `src/services/rate-budget.const.ts`: who it counts (address, user,
device, a body field or the whole center), the window and the limit. A request spends all of its
budgets in one upsert on `rate_limits`: the per-address wall, the route's own budgets and the
person's overall budget. Past one, the answer is `429` with `retryAfter` in the body and a
`Retry-After` header, and a log line names the bucket and route but not the address or username.
Each worker also keeps an in-memory copy of the wall, which sheds a flood before any query runs.

A budget marked `lock` is a lockout. Only failed answers count toward it: a 401 (a wrong setup
token or operator password) or a 404 (an invite code nobody holds). Once it fills, the route
refuses that address or the whole center until the window ends. An address gets 10 invite misses an
hour, and the center gets 100. Google
sign-in is 20 a minute per address, and 20 bad tokens in 15 minutes lock the address. It has no
per-account or center-wide lock: a Google token can't be guessed, and a center-wide lock would let
anyone turn Google sign-in off for everyone. Linking Google is 5 a minute per user. The
operator password locks after 5 failures in 15 minutes per address, 20 an hour center-wide and 50 a
day. A wake push past 20 in 10 minutes from one sender is sent without the wake.

`TRUST_PROXY` says which header holds the caller's address. `ffc` sets it for each target:

| Target                               | `TRUST_PROXY` | Address                                                                                                             |
| ------------------------------------ | ------------- | ------------------------------------------------------------------------------------------------------------------- |
| Supabase project                     | `cloudflare`  | `cf-connecting-ip`, which Cloudflare overwrites on the way in                                                       |
| This machine, Cloudflare Tunnel      | `cloudflare`  | the same, set by Cloudflare before the tunnel                                                                       |
| This machine, Caddy or Funnel        | `xff:2`       | second from the right in `x-forwarded-for`: Caddy or Funnel write the caller, the gateway appends their own address |
| Lite center, any way in but a tunnel | `xff`         | the last entry in `x-forwarded-for`, written by Caddy or Funnel, with no gateway behind them                        |
| Local stack (`supabase start`)       | `xff`         | the last entry in `x-forwarded-for`, which Kong appends                                                             |

Without it the center uses the socket's address. Behind a gateway that is the gateway itself, and
every caller would then share one bucket. Entries further left in `x-forwarded-for` are whatever
the caller sent, so the center never reads them.

Rows whose window has ended are deleted every minute by the `famic-purge` cron job.
