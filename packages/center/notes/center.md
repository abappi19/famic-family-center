# Family center server

Connected to: every phone area that needs a server (account,
messaging, family,
sharing, linked-devices,
centers), the web console,
[family-center](../../../apps/family-center/notes/README.md) (the Supabase host) and
[ffc-cli](../../ffc-cli/notes/README.md) (the deploy).

- [x] A signed descriptor at `/.well-known/famic-center` with the API and realtime addresses
- [x] Accounts: sign up, sign in, sign out, password change, phone number, avatar, export, a
      backup key, your own sharing policy
- [x] Devices: register, keys and prekeys, push token, name, details, and the user directory with
      key bundles and avatars
- [x] Encrypted envelopes: send, fetch, count and acknowledge; deleted after delivery or after the
      retention days
- [x] Live updates: a realtime token and channel, presence and last seen
- [x] Families: the one family, members and roles, invites (single use, a week), the owner
      handover, relationships, family devices, and a sync feed
- [x] Attachments: encrypted uploads and downloads, within the center's upload cap
- [x] GIF search and link previews, both through the center
- [x] Sharing: policies, access, birthdates and link requests
- [x] Push to the phones, through FCM directly or a gateway
- [x] Admin API: setup, claim, operator session, settings, health, usage, audit, meta, the owner
      invite and gateway registration
- [x] Expenses and todos routes (kept; the phones now hold these and share them as encrypted
      list-ops)
- [x] Rate limits counted in Postgres on every host, with lockouts for sign-in, invite and
      operator password guessing
- [x] Drivers per host: files (local, storage, none), key-value (memory, Postgres), publish (Bun,
      realtime, none), push (FCM, gateway), image (Bun, passthrough)
- [ ] Planned: admin by role on the member's session, owner-only admin grants, and no slug route
      (famic-experience plan, P4); then the operator token and its tables go (famic-experience plan, P8)
- [ ] Planned: direct FCM push on the Supabase host when the service account is set
      (famic-experience plan, P2)

## How it works

The same routes serve both hosts. What differs per host is a driver: where files go, how a
message is published to the phones, how push leaves. The center never sees message text, and
push text names people and the family, never what anyone wrote.

## Rate limits

Every limit is one line in `src/services/rate-budget.const.ts`: who it counts (address, user,
device, a body field or the whole center), the window and the limit. A request spends all of its
budgets in one upsert on `rate_limits`: the per-address wall, the route's own budgets and the
person's overall budget. Past one, the answer is `429` with `retryAfter` in the body and a
`Retry-After` header, and a log line names the bucket and route but not the address or username.
Each worker also keeps an in-memory copy of the wall, which sheds a flood before any query runs.

A budget marked `lock` is a lockout. Only failed answers count toward it: a 401 (wrong password or
setup token) or a 404 (an invite code nobody holds). Once it fills, the route refuses that address,
username or the whole center until the window ends, even when the right password comes in. Sign-in
locks a username after 5 failures in 15 minutes and after 20 in a day. Each address gets 20 failed
sign-ins in 15 minutes, and the center as a whole gets 100 an hour, so a botnet spread over many
addresses gains nothing. An address gets 10 invite misses an hour, and the center gets 100. The
operator password locks after 5 failures in 15 minutes per address, 20 an hour center-wide and 50 a
day. A wake push past 20 in 10 minutes from one sender is sent without the wake.

`TRUST_PROXY` says which header holds the caller's address. `ffc` sets it for each target:

| Target                          | `TRUST_PROXY` | Address                                                                                                             |
| ------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------- |
| Supabase project                | `cloudflare`  | `cf-connecting-ip`, which Cloudflare overwrites on the way in                                                       |
| This machine, Cloudflare Tunnel | `cloudflare`  | the same, set by Cloudflare before the tunnel                                                                       |
| This machine, Caddy or Funnel   | `xff:2`       | second from the right in `x-forwarded-for`: Caddy or Funnel write the caller, the gateway appends their own address |
| Local stack (`supabase start`)  | `xff`         | the last entry in `x-forwarded-for`, which Kong appends                                                             |

Without it the center uses the socket's address. Behind a gateway that is the gateway itself, and
every caller would then share one bucket. Entries further left in `x-forwarded-for` are whatever
the caller sent, so the center never reads them.

Rows whose window has ended are deleted every minute by the `famic-purge` cron job.
