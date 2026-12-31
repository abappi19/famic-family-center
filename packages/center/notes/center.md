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
