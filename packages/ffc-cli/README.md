# ffc-cli

Sets up a Famic family center on a Supabase project you own, on your own Linux server, or on a local Supabase stack, and prints the owner invite for it.

## Install

On any Linux or macOS machine:

```
curl -fsSL https://famic.axonpack.dev/install.sh | bash
```

`install.sh` (served by famic.axonpack.dev) checks curl and tar, installs Bun if it's missing, downloads the latest release tarball, checks its sha256, unpacks it into `~/famic-center/releases/<version>` with a `current` link, and runs `bun ffc.js` there. Run the same line again to update a center: it downloads a newer release if there is one.

With no arguments at a terminal, `ffc` asks where the center should run:

- A Supabase project: it checks the Supabase CLI (and offers to install it with Homebrew on a Mac), runs `supabase login` if there is no token, lists your projects to pick from, and asks for the database password unless `SUPABASE_DB_PASSWORD` is set.
- This machine: it checks Docker (and runs Docker's install script on Linux), finds whether the machine has a public IP or sits behind a router, and asks how phones reach it:
  - Its own address (only with a public IP): it checks ports 80 and 443 are free, asks for a domain (suggesting `<public ip>.sslip.io`, so no domain is needed), and checks the domain points here. Caddy gets the certificate.
  - Cloudflare Tunnel: it checks cloudflared (installed with Homebrew on a Mac, or into `~/famic-center/bin` on Linux), runs `cloudflared tunnel login` unless you're logged in, asks for the hostname, creates the `famic-center` tunnel and its DNS record, and runs the tunnel in a container beside the stack.
  - Tailscale Funnel: it checks Tailscale is logged in and Funnel is allowed (with the admin link if it isn't), picks the first Funnel port (443, 8443, 10000) that nothing else serves on, and turns Funnel on for the gateway at `127.0.0.1:8000`. The address is the machine's `ts.net` name.

  The default is its own address with a public IP, else Funnel. Behind a router it warns that the family can't send or sync while the machine sleeps.

- A VPS I can SSH into: it asks for `user@host`, checks SSH logs in with a key, shows the server's system and CPUs, and runs the install line there with `ssh -t`, under a `── on user@host ──` line.

If a center already answers at that address, it says so, keeps its keys and updates it. Otherwise it asks for the family's name. Each step then shows as one line with a spinner, and a command's output appears only when it fails. Centers this machine set up before are listed first, as "Update ...".

`ffc --dry-run` (or `bash -s -- --dry-run` after the curl line) asks the same questions and runs the checks that only read, then prints the logins, the tunnel, Funnel and SSH commands and the deploy steps instead of running them.

Run by the installer, `ffc` keeps its state in `~/famic-center` (`FFC_HOME`): `.hosted-<ref>.env` for a Supabase project, `server/` for your own server. Run from a checkout without `FFC_HOME`, it keeps the Supabase state beside `apps/family-center`.

From an unpacked release, run `bun ffc.js [<command> [options]]`. From a checkout, run `bun install` at the root, then:

```
bun packages/ffc-cli/src/cli.ts [<command> [options]]
```

## Commands

```
ffc
ffc deploy --project-ref <ref> [--name <family name>] [--uploads on|off] [--upload-cap <MB>] [--drizzle <dir>] [--fcm-service-account <path>] [--dry-run] [--yes]
ffc deploy --server [--domain <host>] [--reach caddy|tunnel|funnel] [--name <family name>] [...]
ffc deploy --local [--api-url <url>] [--name <family name>] [...]
ffc local-keys
```

- `deploy --project-ref <ref>` deploys to your Supabase project. Run `supabase login` first. The guide, with every step and option, is [apps/family-center/docs/deploy.md](../../apps/family-center/docs/deploy.md).
- `ffc` with no arguments runs the questions above. Without a terminal it prints the usage.
- `deploy --server` runs the center on this machine with Supabase's own self-hosting setup in Docker, and Caddy for HTTPS. With Caddy it also runs coturn for calls on TCP and UDP 3478, relaying on UDP 49160-49200, with a secret it makes once (`FAMIC_TURN_SECRET` in `server/famic.env`). `--domain` is the name that points at this machine; left out, it is `<public ip>.sslip.io`. `--reach` says what's in front of the stack: `caddy` (the default), or `tunnel` and `funnel` for a tunnel or Funnel the questions set up, which need `--domain` (a tunnel also needs its token in `FAMIC_TUNNEL_TOKEN` the first time). The guide is [apps/family-center/docs/server.md](../../apps/family-center/docs/server.md).
- `deploy --local` deploys to the stack that `apps/family-center/scripts/local.sh up` started ([local.md](../../apps/family-center/docs/local.md)). It writes the secrets to `apps/family-center/.local-secrets.env` and restarts `supabase functions serve` with them. If realtime doesn't trust the center's key, it restarts the stack (the data is kept).
- `--api-url <url>` (with `--local`) replaces `http://127.0.0.1:54321` as the center's address, for phones that reach this computer another way, for example `https://<mac>.<tailnet>.ts.net` from `tailscale serve --bg 54321`. The join links and QR codes carry it. It is `https://host[:port]` with no path.
- `local-keys` makes the local realtime signing key file, which `local.sh up` calls before it starts the stack.
- `--fcm-service-account <path>` turns on push from your own center: the Firebase service account key (JSON) is checked, stored in the state file and set as the `FCM_SERVICE_ACCOUNT` function secret. Give it once; a rerun keeps it. Without it the center pushes through the gateway setting (`FAMIC_GATEWAY_URL`), which famic no longer hosts, so closed apps get no push. [deploy.md](../../apps/family-center/docs/deploy.md#push) says where to download the key.
- `--dry-run` prints each step and its command and changes nothing.
- `--yes` (with `--project-ref`) answers the Supabase CLI's confirmation for migrations, secrets and functions, for runs with no one at the terminal. Check the `--dry-run` first.

Both deploys end the same way: the command reserves the owner invite with the setup token and prints a QR code and a link like `https://famic.axonpack.dev/join?f=<code>&i=<invite>`. The first person to redeem it becomes the family's owner and an admin. When the center already has a family, it says so and prints no invite.

A rerun is safe. Migrations skip what's applied, the center's keys are kept (`.hosted-<ref>.env`, `server/famic.env` or `.local-secrets.env`), the realtime key is imported once, and the SQL steps replace what they wrote last time. Only the setup token changes.

## Errors

The command stops at the first step that fails, prints the reason and the usage, and exits with 1. The messages you're most likely to see:

| Message                                                                        | Fix                                                               |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| `Pass exactly one of --project-ref, --server or --local.`                      | Pick one target.                                                  |
| `--domain goes with --server and is a host name, like family.example.com.`     | Drop the `https://` and any path.                                 |
| `Install Docker: …`                                                            | Install it, or let the questions install it.                      |
| `--reach is caddy, tunnel or funnel; tunnel and funnel need --domain.`         | Pass the hostname or `ts.net` name with `--domain`.               |
| `Port 443 is in use by …: stop it or pick Cloudflare Tunnel, …`                | Stop that program, or pick a tunnel or Funnel.                    |
| `Realtime refuses the center key. …`                                           | See server.md, Realtime.                                          |
| `That is not a project ref.`                                                   | Use the 20 lowercase letters from the dashboard URL.              |
| `--fcm-service-account must be a readable Firebase service account JSON file.` | Check the path and that it is the downloaded key.                 |
| `--fcm-service-account needs client_email, private_key and project_id (...)`   | Download the key again (see deploy.md, Push).                     |
| `--api-url goes with --local and looks like https://host[:port], no path.`     | Use it only with `--local`, and drop any path.                    |
| `--name is 1 to 80 characters.`                                                | Shorten the name.                                                 |
| `--upload-cap is 1 to 49 (MB).`                                                | Pick a cap in range.                                              |
| `Install the Supabase CLI: …`                                                  | Install it.                                                       |
| `The local stack is not running. …`                                            | Run `scripts/local.sh up`.                                        |
| `Run supabase login, or set SUPABASE_ACCESS_TOKEN, …`                          | Log in, or export a personal access token.                        |
| `supabase <command> exited with <code>`                                        | Read the Supabase CLI's output above it.                          |
| `<url>/health does not answer.`                                                | Check the function logs, then rerun.                              |
| `Reserving the owner invite failed: <status> <body>`                           | A `401` means the functions run with an older setup token; rerun. |

## Tests

`bun run test` in this folder runs the step and rerun tests with the Supabase CLI and HTTP mocked, and the server file tests (the stack's secrets, the realtime key set, the compose override). `apps/family-center/scripts/smoke.sh` checks a running local center over HTTP, owner invite included.
