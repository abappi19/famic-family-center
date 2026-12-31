# Run a family center on your own server

`ffc` can run the family center on a Linux server you control (a VPS is enough). It uses Supabase's own self-hosting setup in Docker, so the server runs the same functions and migrations as a Supabase project, and Caddy in front of it for HTTPS.

## Before you start

- A Linux server with a public IP address, ports 80 and 443 open, and about 4 GB of memory. Run the installer as root, or as a user in the `docker` group.
- Docker with Compose. If it's missing, the installer offers to run Docker's script (`curl -fsSL https://get.docker.com | sudo sh`).
- git, which fetches Supabase's self-hosting files.
- A domain pointed at the server, if you have one. Without one, the installer uses `<public ip>.sslip.io`, a free name that resolves to that IP. The app needs HTTPS, and Caddy gets the certificate for either name.

## Set it up

On the server:

```
curl -fsSL https://famic.axonpack.dev/install.sh | bash
```

Pick "My own server (VPS)", accept or change the domain, and type the family's name. Without a terminal, pass everything as flags:

```
curl -fsSL https://famic.axonpack.dev/install.sh | bash -s -- deploy --server --domain family.example.com --name "Rahman family"
```

It ends with the owner invite as a QR code and a link, as a Supabase deploy does.

## What it does

1. Checks Docker, then stages the functions and migrations it carries.
2. The first time only, fetches the `docker/` folder of Supabase's repo at a pinned commit into `~/famic-center/server`.
3. Makes every secret in Supabase's `.env.example` (as its `utils/generate-keys.sh` does) and the center's keys (`server/famic.env`). Both are made once and kept, and readable only by you.
4. Writes `docker-compose.famic.yml` over Supabase's compose file: realtime trusts the center's key, the functions get the center's secrets, Caddy serves the domain, and the gateway and database pooler ports are closed, so Caddy is the only thing reachable from outside.
5. Copies the bundled functions into `volumes/functions/<name>/` and starts the stack (`docker compose -p famic-center up -d --wait`). The first start downloads the images.
6. Applies the migrations with `psql` in the database container, recording each in `supabase_migrations.schema_migrations`, then the same Vault, row level security, storage and cron steps as a Supabase deploy.
7. Joins a device topic with a token the center's key signed, to check realtime trusts it, then reserves the owner invite.

## Running it again

Run the same install line on the server. It lists the center as "Update ...", keeps every key and the data, moves the functions and migrations to the new version, and recreates the containers whose settings changed. Supabase itself stays on the commit it was set up with.

Keep `~/famic-center/server` backed up: `.env` and `famic.env` hold the keys, and `volumes/db/data` holds the database.

## Realtime

Devices join realtime with tokens the center signs with its ES256 key. Supabase's compose file has a slot for this, `API_JWT_JWKS` on the realtime service ("EC public + legacy symmetric"). The override sets it from `FAMIC_REALTIME_JWKS` in `.env`: the public half of the center's key, plus the HS256 secret the anon key is signed with. Realtime reads it when its container starts and recreates its tenant on every start. If the last step says realtime refuses the key, check that line, then run the installer again.

## After setup

The stack keeps running after the installer exits, and Docker restarts it after a reboot. Supabase Studio's login is in `.env` (`DASHBOARD_USERNAME`, `DASHBOARD_PASSWORD`).
