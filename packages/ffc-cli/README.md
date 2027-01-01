# ffc-cli

Sets up a Famic family center on a Supabase project you own, on your own Linux server, or on a local Supabase stack, and prints the owner invite for it.

## Install

On any Linux or macOS machine:

```
curl -fsSL https://famic.axonpack.dev/install.sh | bash
```

`install.sh` (served by famic.axonpack.dev) checks curl and tar, installs Bun if it's missing, downloads the latest release tarball, checks its sha256, unpacks it into `~/famic-center/releases/<version>` with a `current` link, and runs `bun ffc.js` there. Run the same line again to update a center: it downloads a newer release if there is one.

On a Linux server (x64 or arm64) with less than 1.5 GB of memory, `install.sh` downloads the lite release instead (`famic-center-lite-<version>-linux-<arch>.tar.gz`, named by `lite.json` on the `lite-latest` release) into `~/famic-center/lite/releases/<version>`, and `ffc` sets up the lite center there. `FFC_LITE=1` or `FFC_LITE=0` overrides the choice, and a server that already runs one edition keeps it.

With no arguments at a terminal, `ffc` asks where the center should run:

- A Supabase project: it checks the Supabase CLI (and offers to install it with Homebrew on a Mac), runs `supabase login` if there is no token, lists your projects to pick from, and asks for the database password unless `SUPABASE_DB_PASSWORD` is set.
- This machine: first it checks the memory, CPUs, free disk and architecture and says which edition fits, in one line. Below 1.5 GB of memory on Linux that's the lite center: no Docker, and a question about turning off snapd and the SSM agent when the server has snap. Otherwise it checks Docker (and runs Docker's install script on Linux). Either way it finds whether the machine has a public IP or sits behind a router, and asks how phones reach it:
  - Its own address (only with a public IP): it checks ports 80 and 443 are free, asks for a domain (suggesting `<public ip>.sslip.io`, so no domain is needed), and checks the domain points here. Caddy gets the certificate.
  - Cloudflare Tunnel: it checks cloudflared (installed with Homebrew on a Mac, or into `~/famic-center/bin` on Linux), runs `cloudflared tunnel login` unless you're logged in, asks for the hostname, creates the `famic-center` tunnel and its DNS record, and runs the tunnel in a container beside the stack.
  - Tailscale Funnel: it checks Tailscale is logged in and Funnel is allowed (with the admin link if it isn't), picks the first Funnel port (443, 8443, 10000) that nothing else serves on, and turns Funnel on for the gateway at `127.0.0.1:8000`. The address is the machine's `ts.net` name.

  The default is its own address with a public IP, else Funnel. Behind a router it warns that the family can't send or sync while the machine sleeps. A tunnel or Funnel carries no UDP, so the wizard says calls connect directly, with no relay. The lite center takes the same three choices: Funnel points at the center on `127.0.0.1:8787`, and a tunnel runs cloudflared as the `famic-cloudflared` systemd service (its token in `~/famic-center/lite/cloudflared.env`) pointed at the same address. Neither installs Caddy or coturn. Lite keeps the wizard's upload answers in `center.env` (`FAMIC_UPLOADS`, `FAMIC_UPLOAD_CAP`, read by the center), checks that the `/ws` socket opens at the public address, and turns off the old way in when a rerun picks another reach.

- A VPS I can SSH into: it asks for `user@host`, checks SSH logs in with a key, shows the server's system and CPUs, and runs the install line there with `ssh -t`, under a `── on user@host ──` line.

If a center already answers at that address, it says so, keeps its keys and updates it. Otherwise it asks for the family's name. Each step then shows as one line with a spinner, and a command's output appears only when it fails. Centers this machine set up before are listed first, as "Update ...".

`ffc --dry-run` (or `bash -s -- --dry-run` after the curl line) asks the same questions and runs the checks that only read, then prints the logins, the tunnel, Funnel and SSH commands and the deploy steps instead of running them.

Run by the installer, `ffc` keeps its state in `~/famic-center` (`FFC_HOME`): `.hosted-<ref>.env` for a Supabase project, `server/` for your own server, `lite/` for a lite center. Run from a checkout without `FFC_HOME`, it keeps the Supabase state beside `apps/family-center`.

`ffc.js` takes no commands and no flags except `--dry-run`, and it needs a terminal. There is no other way to set up or update a center. Contributors who test against a `supabase start` stack use `bun run dev deploy --local` from the repo root, described in [local.md](../../apps/family-center/docs/local.md).

What each answer does:

- A Supabase project deploys to it. Run `supabase login` first (the questions do it if there is no token). The guide, with every step, is [apps/family-center/docs/deploy.md](../../apps/family-center/docs/deploy.md).
- This machine runs the center with Supabase's own self-hosting setup in Docker, and Caddy for HTTPS. With Caddy it also runs coturn for calls on TCP and UDP 3478, relaying on UDP 49160-49200, with a secret it makes once (`FAMIC_TURN_SECRET` in `server/famic.env`). The domain is the name that points at this machine, or `<public ip>.sslip.io` if you take the suggestion. A tunnel or Funnel needs a hostname (a tunnel also needs its token in `FAMIC_TUNNEL_TOKEN` the first time). The guide is [apps/family-center/docs/server.md](../../apps/family-center/docs/server.md).
- `--dry-run` (after `bash -s --`) prints each step and its command and changes nothing.

Both deploys end the same way: the command reserves the owner invite with the setup token and prints a QR code and a link like `https://famic.axonpack.dev/join?f=<code>&i=<invite>`. The first person to redeem it becomes the family's owner and an admin. When the center already has a family, it prints no invite. It prints the family link (`https://famic.axonpack.dev/join?f=<code>`) and its QR code instead, so an existing member can reconnect on a new phone by signing in with the same Google account and opening it. After that it lists the family's members who have no Google account (people who joined with a password before Google sign-in), leaving out children. In a terminal it asks "Make a sign-in link for one of them?" and prints that member's link and QR code. The first Google account that signs in with it becomes the member's sign-in, with the same family, role and data. The link works once, for 7 days. With no terminal it prints the list and `Run this again in a terminal to make a sign-in link for one of them.`

A rerun is safe. Migrations skip what's applied, the center's keys are kept (`.hosted-<ref>.env`, `server/famic.env` or `.local-secrets.env`), the realtime key is imported once, and the SQL steps replace what they wrote last time. Only the setup token changes.

## Errors

The command stops at the first step that fails, prints the reason and exits with 1. The messages you're most likely to see:

| Message                                                                    | Fix                                                               |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `Install Docker: …`                                                        | Install it, or let the questions install it.                      |
| `Port 443 is in use by …: stop it or pick Cloudflare Tunnel, …`            | Stop that program, or pick a tunnel or Funnel.                    |
| `Realtime refuses the center key. …`                                       | See server.md, Realtime.                                          |
| `Install the Supabase CLI: …`                                              | Install it.                                                       |
| `The local stack is not running. …`                                        | Run `scripts/local.sh up`.                                        |
| `Run supabase login, or set SUPABASE_ACCESS_TOKEN, …`                      | Log in, or export a personal access token.                        |
| `supabase <command> exited with <code>`                                    | Read the Supabase CLI's output above it.                          |
| `<url>/health does not answer.`                                            | Check the function logs, then rerun.                              |
| `Reserving the owner invite failed: <status> <body>`                       | A `401` means the functions run with an older setup token; rerun. |
| `This server has … of memory and the full stack needs at least 1 GB. …`    | The wizard picks lite there.                                      |
| `The lite center runs on Linux only.` / `… built for x64 and arm64 …`      | Use a Linux x64 or arm64 server, or the full stack.               |
| `The lite center needs about 1 GB of free disk, …`                         | Free some disk.                                                   |
| `This server already runs the … center. Moving it to … isn't built yet: …` | The wizard keeps the edition the server runs.                     |
| `The lite center needs apt-get (Ubuntu or Debian with systemd).`           | Use Ubuntu or Debian.                                             |
| `The lite center <v> did not answer on /health, so <old> runs again. …`    | Read `journalctl -u famic-center`; the old release keeps running. |
| `No tunnel token. Run the install line again and pick Cloudflare Tunnel.`  | A lite tunnel rerun lost its saved token; pick the tunnel again.  |
| `This is the lite download, which sets up the lite center only. …`         | Run the install line with `FFC_LITE=0`.                           |

## Tests

`bun run test` in this folder runs the step and rerun tests with the Supabase CLI and HTTP mocked, the server file tests (the stack's secrets, the realtime key set, the compose override), the edition choice, the lite files, and the lite release switch and rollback. `apps/family-center/scripts/smoke.sh` checks a running local center over HTTP, owner invite included.
