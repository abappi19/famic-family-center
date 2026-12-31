# Run a family center on your own server

`ffc` can run the family center on a machine you control: a VPS, or a computer at home. It uses Supabase's own self-hosting setup in Docker, so the machine runs the same functions and migrations as a Supabase project. In front of it goes one of three things, which you pick:

- Caddy, which gets a Let's Encrypt certificate. This needs a public IP and ports 80 and 443.
- A Cloudflare Tunnel to a hostname on a domain in your Cloudflare account.
- Tailscale Funnel, for a free `<machine>.ts.net` address.

A machine behind a router has no public IP, so it gets a tunnel or Funnel. The family can't send messages or sync while it sleeps or is off.

## Before you start

- Linux or macOS with at least 1 GB of memory, 2 GB to be safe. A 512 MB server doesn't work (see [capacity.md](capacity.md)). For Caddy, a public IP with ports 80 and 443 open, and for calls TCP and UDP 3478 and UDP 49160-49200. Run the installer as root or as a user with sudo; the wizard adds that user to the `docker` group.
- `unzip`, which Bun's installer needs (`sudo apt-get install -y unzip` on a fresh Ubuntu).
- Docker with Compose. If it's missing, the installer offers to run Docker's script (`curl -fsSL https://get.docker.com | sudo sh`).
- git, which fetches Supabase's self-hosting files.
- A domain pointed at the server, if you have one. Without one, the installer uses `<public ip>.sslip.io`, a free name that resolves to that IP. The app needs HTTPS, and Caddy gets the certificate for either name.

## Set it up

On the server:

```
curl -fsSL https://famic.axonpack.dev/install.sh | bash
```

Pick "This machine", then how phones reach it, and type the family's name. From your own computer you can also pick "A VPS I can SSH into": it runs the same line on the server over SSH, and its questions come up in your terminal. Without a terminal, pass everything as flags:

```
curl -fsSL https://famic.axonpack.dev/install.sh | bash -s -- deploy --server --domain family.example.com --name "Rahman family"
```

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
