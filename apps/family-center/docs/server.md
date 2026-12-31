# Run a family center on your own server

`ffc` can run the family center on a machine you control: a VPS, or a computer at home. It uses Supabase's own self-hosting setup in Docker, so the machine runs the same functions and migrations as a Supabase project. In front of it goes one of three things, which you pick:

- Caddy, which gets a Let's Encrypt certificate. This needs a public IP and ports 80 and 443.
- A Cloudflare Tunnel to a hostname on a domain in your Cloudflare account.
- Tailscale Funnel, for a free `<machine>.ts.net` address.

A machine behind a router has no public IP, so it gets a tunnel or Funnel. The family can't send messages or sync while it sleeps or is off.

On a Linux server with less than 1.5 GB of memory, `ffc` installs the lite center instead: one process, with Postgres, Caddy and coturn from the system's packages and no Docker. See [The lite center](#the-lite-center) below.

## Before you start

- Linux or macOS with at least 1.5 GB of memory for the full stack, 2 GB to be safe. Below 1.5 GB on Linux you get the lite center, which runs in 512 MB (see [capacity.md](capacity.md)). For Caddy, a public IP with ports 80 and 443 open, and for calls TCP and UDP 3478 and UDP 49160-49200. Run the installer as root or as a user with sudo; the wizard adds that user to the `docker` group.
- `unzip`, which Bun's installer needs (`sudo apt-get install -y unzip` on a fresh Ubuntu).
- Docker with Compose. If it's missing, the installer offers to run Docker's script (`curl -fsSL https://get.docker.com | sudo sh`).
- git, which fetches Supabase's self-hosting files.
- A domain pointed at the server, if you have one. Without one, the installer uses `<public ip>.sslip.io`, a free name that resolves to that IP. The app needs HTTPS, and Caddy gets the certificate for either name.

## Set it up

On the server:

```
curl -fsSL https://famic.axonpack.dev/install.sh | bash
```

Pick "This machine", then how phones reach it, and type the family's name. From your own computer you can also pick "A VPS I can SSH into": it runs the same line on the server over SSH, and its questions come up in your terminal.

It ends with the owner invite as a QR code and a link, as a Supabase deploy does.

## On a VPS from your computer

1. Make the server: Ubuntu 24.04 with at least 1 GB of memory. Note its public IP and the SSH user (`ubuntu` on Lightsail and EC2, `root` on most others).
2. In the provider's firewall, open TCP 80 and 443, TCP and UDP 3478, and UDP 49160-49200. On Lightsail that's the instance's Networking tab.
3. Make sure `ssh user@ip` logs in with a key. With a downloaded key, load it into your agent first: `ssh-add <key file>`.
4. On your computer, run the install line and pick "A VPS I can SSH into", then type `user@ip`. The server's questions come up in your terminal: pick "This machine", "Its own address", keep the `sslip.io` name or type your domain, then the family's name.

On a cloud server the public IP isn't on any network interface, so the wizard asks the provider's metadata address to tell it from a machine behind a router. A user other than root is added to the `docker` group, and the wizard starts again under that group.

## What it does

1. Checks Docker, then stages the functions and migrations it carries.
2. The first time only, fetches the `docker/` folder of Supabase's repo at a pinned commit into `~/famic-center/server`.
3. Makes every secret in Supabase's `.env.example` (as its `utils/generate-keys.sh` does) and the center's keys (`server/famic.env`). Both are made once and kept, and readable only by you.
4. Writes `docker-compose.famic.yml` over Supabase's compose file: realtime trusts the center's key, the functions get the center's secrets, the front door you picked is added (a Caddy or cloudflared container, or the gateway on `127.0.0.1:8000` for Funnel), and the database pooler and the Data API (PostgREST) are left off, since the center talks to Postgres directly. On a machine with less than 2 GB of memory, Studio and its meta service are left off too.
5. Copies the bundled functions into `volumes/functions/<name>/` and starts the stack (`docker compose -p famic-center up -d --wait`). The first start downloads the images.
6. Applies the migrations with `psql` in the database container, recording each in `supabase_migrations.schema_migrations`, then the same Vault, row level security, storage and cron steps as a Supabase deploy.
7. Joins a device topic with a token the center's key signed, to check realtime trusts it, then reserves the owner invite.

## Running it again

Run the same install line on the server. It lists the center as "Update ...", keeps every key and the data, moves the functions and migrations to the new version, and recreates the containers whose settings changed. Supabase itself stays on the commit it was set up with.

Keep `~/famic-center/server` backed up: `.env` and `famic.env` hold the keys, and `volumes/db/data` holds the database.

## Calls (TURN)

With Caddy in front, the stack also runs coturn on the host network, so calls connect on mobile networks where a direct connection fails. Open TCP and UDP 3478 and UDP 49160-49200 in the server's firewall (on a cloud server, in its provider's console). `ffc` makes `FAMIC_TURN_SECRET` once and keeps it in `famic.env`; the center hands each member a TURN login made from it at `GET /calls/ice-servers`, valid 12 hours. coturn refuses to relay to the server itself or to private addresses (10/8, 172.16/12, 192.168/16, 100.64/10, link-local and their IPv6 kinds). There is no TURN over TLS on 5349 yet. A tunnel or Funnel carries no UDP, so those centers run no coturn and hand out STUN only.

## Realtime

Devices join realtime with tokens the center signs with its ES256 key. Supabase's compose file has a slot for this, `API_JWT_JWKS` on the realtime service ("EC public + legacy symmetric"). The override sets it from `FAMIC_REALTIME_JWKS` in `.env`: the public half of the center's key, plus the HS256 secret the anon key is signed with. Realtime reads it when its container starts and recreates its tenant on every start. If the last step says realtime refuses the key, check that line, then run the installer again.

## After setup

The stack keeps running after the installer exits, and Docker restarts it after a reboot. Supabase Studio's login is in `.env` (`DASHBOARD_USERNAME`, `DASHBOARD_PASSWORD`). Studio isn't started on a machine with less than 2 GB of memory.

## The lite center

A server with less than 1.5 GB of memory (a $5 VPS has 512 MB) gets the lite center. It's the same center code and the same database schema, run as one compiled program, so it needs no Docker and no Supabase. Phones see a center whose realtime is a plain WebSocket at `wss://<domain>/ws`; the app picks that up from the descriptor.

`install.sh` decides before it downloads anything: under 1.5 GB of memory on Linux (x64 or arm64) it fetches the newest lite release (`famic-center-lite-<version>-linux-<arch>.tar.gz`, with `ffc.js` and the program, checked against its `.sha256`) into `~/famic-center/lite/releases/<version>`. `FFC_LITE=1` or `FFC_LITE=0` before `bash` overrides that, and a server that already runs one edition keeps it. `ffc deploy --server --edition lite|full` does the same for scripts. The full stack is refused below 1 GB.

Lite needs Ubuntu or Debian with systemd and sudo and about 1 GB of free disk. It is reached the same three ways as the full stack. With a public IP, Caddy gets the certificate, and the firewall ports are TCP 80 and 443, TCP and UDP 3478, UDP 49160-49200. Behind a router, pick Cloudflare Tunnel (cloudflared runs as the `famic-cloudflared` service, with its token in `~/famic-center/lite/cloudflared.env`) or Tailscale Funnel (pointed at `127.0.0.1:8787`). Those two install neither Caddy nor coturn, and calls connect directly, with no relay.

What `ffc` does on a lite server:

1. Installs `postgresql` with apt, and `caddy` and `coturn` too when Caddy is the way in.
2. Adds a 512 MB swap file with `vm.swappiness=10` when the server has no swap, and asks whether to turn off snapd and the SSM agent, which free about 40 MB on a cloud image. Without a terminal, `--yes` turns them off.
3. Makes the center's keys and a database password once and keeps them in `~/famic-center/lite/center.env`, readable only by you. The same file holds how phones reach the center (`FAMIC_REACH`) and your upload choices (`FAMIC_UPLOADS` on or off, `FAMIC_UPLOAD_CAP` in MB). A rerun that picks another reach first turns off the old one: Caddy and coturn, the `famic-cloudflared` service, or the Funnel.
4. Sets Postgres small (`shared_buffers=16MB`, 10 connections, localhost only) in `/etc/postgresql/<version>/main/conf.d/famic.conf`, and makes the `famic` role and database.
5. Reads `lite.json` from the `lite-latest` release, downloads the program for this architecture and checks its sha256.
6. With Caddy, writes `/etc/caddy/Caddyfile` (your domain, passed to `127.0.0.1:8787`) and `/etc/turnserver.conf` (the TURN secret, the public and private address it found). With a tunnel, writes the token and `famic-cloudflared.service`. Always writes the systemd units `famic-center.service` and `famic-center-backup.timer`.
7. Points `~/famic-center/lite/current` at the release, restarts the center and waits up to 30 seconds for `/health`. The center runs the database migrations itself when it starts.
8. Checks that `wss://<domain>/ws` opens at the public address. If it doesn't, the error says where to look: the Caddy and firewall settings, `journalctl -u famic-cloudflared`, or `tailscale funnel status`.
9. Reserves the owner invite, as every target does.

Updating is running the install line again. When the version changes, `ffc` first dumps the database, then moves `current` to the new release and restarts. If the new release doesn't answer within 30 seconds, `current` goes back to the release that ran before, the center restarts on it, and `ffc` stops with the reason. It keeps the newest three releases. Migrations only ever add, so an older release still runs on the newer schema.

Files on a lite server:

| Path                             | What it is                                                                                    |
| -------------------------------- | --------------------------------------------------------------------------------------------- |
| `~/famic-center/lite/center.env` | The keys, the database address, the reach, the upload limits and the TURN secret (Caddy only) |
| `~/famic-center/lite/releases/`  | The downloaded releases; `current` points at the running one                                  |
| `~/famic-center/lite/data/`      | Attachments, until each recipient has them                                                    |
| `~/famic-center/lite/backups/`   | `pg_dump` files: nightly at about 03:30 and before an update, kept 14 days                    |

Logs are in `journalctl -u famic-center`. The center restarts on its own if it stops, and systemd soft-caps it at 300 MB (`MemoryHigh`).
