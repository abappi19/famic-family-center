# Famic family center

A family center is the small server a family's Famic apps talk to. It holds the encrypted messages until each phone collects them, the family's shared lists and money, and the invites. Everyone in the family joins it through an invite link from its owner. This repo is the center and `ffc`, the command that sets one up and updates it.

## Set one up

On a Linux or macOS machine:

```
curl -fsSL https://famic.axonpack.dev/install.sh | bash
```

The installer checks curl and tar, installs Bun if it's missing, downloads the latest release (`famic-family-center-<version>.tar.gz`, checked against its `.sha256`) into `~/famic-center/releases/<version>`, and then asks where the center should run:

- **A Supabase project.** The free plan works. `ffc` installs the Supabase CLI if needed, logs you in, lists your projects and deploys the functions and migrations there. Guide: [apps/family-center/docs/deploy.md](apps/family-center/docs/deploy.md).
- **This machine.** Supabase's self-hosting setup runs in Docker here (Docker is installed on Linux if it's missing). Then you pick how phones reach it:
  - **Its own address**, when the machine has a public IP. Caddy gets a Let's Encrypt certificate. You don't need a domain: `ffc` offers a free `<ip>.sslip.io` name. Ports 80 and 443 must be free.
  - **Cloudflare Tunnel**, for a hostname on a domain in your Cloudflare account. `ffc` installs cloudflared, logs you in, creates the tunnel and its DNS record, and runs the tunnel in a container beside the stack.
  - **Tailscale Funnel**, for a free `<machine>.ts.net` address. Tailscale must be logged in, with Funnel allowed for the machine.

  Behind a router (no public IP) the tunnel and Funnel are the only choices, and the family can't send messages or sync while the machine sleeps. Guide: [apps/family-center/docs/server.md](apps/family-center/docs/server.md).

- **A small Linux server (under 1.5 GB of memory)** gets the lite center: the installer downloads the lite release instead, and `ffc` sets up Postgres, Caddy and coturn without Docker. It fits a 512 MB VPS. `FFC_LITE=0` before `bash` asks for the full one. Guide: [server.md, the lite center](apps/family-center/docs/server.md#the-lite-center).
- **A VPS you can SSH into.** `ffc` checks it can log in with your key, shows the server's system and CPUs, and runs the same install line there. Its questions come up in your terminal.

It ends with the owner invite as a QR code and a link. Open it on your phone in Famic. Whoever uses it first becomes the family's owner.

Each step shows as one numbered line. A command's output appears only when the step fails, together with the reason and what to do.

To see the questions and checks without changing anything, add `--dry-run`:

```
curl -fsSL https://famic.axonpack.dev/install.sh | bash -s -- --dry-run
```

It prints the logins, tunnel and Funnel commands and the deploy steps it would run.

## Update

Run the same line again where you set the center up. It downloads the newest release if there is one, points `~/famic-center/current` at it, finds the center and updates it. The center's keys stay the same, so every phone stays joined.

## Without the installer

From an unpacked release: `bun ffc.js` (or `bun ffc.js --help` for the flags). From a checkout, for development:

```
bun install
bun packages/ffc-cli/src/cli.ts                 # the questions
bun packages/ffc-cli/src/cli.ts --help          # the flags, for scripts
```

## What's here

| Folder               | What it is                                                                   | Licence  |
| -------------------- | ---------------------------------------------------------------------------- | -------- |
| `packages/center`    | `@famic/center`: the API, its services, the Drizzle schema and migrations    | AGPL-3.0 |
| `apps/family-center` | The Supabase host: one Edge Function per API path, SQL migrations, config    | AGPL-3.0 |
| `apps/center-lite`   | The lite center: the core in one process, for servers under 1.5 GB           | AGPL-3.0 |
| `packages/ffc-cli`   | `ffc`, the setup and update command                                          | AGPL-3.0 |
| `packages/crypto`    | `@famic/crypto`: key checks, the center's key, link sealing, media rules     | MIT      |
| `packages/shared`    | `@famic/shared`: the center contracts and the split, budget and summary math | MIT      |
| `packages/tsconfig`  | `@famic/tsconfig`: the TypeScript bases                                      | MIT      |

Everything it does, as a checklist: [docs/features.md](docs/features.md). How the pieces fit, and the files the apps keep their own copy of: [ARCHITECTURE.md](ARCHITECTURE.md).

`bun run typecheck`, `bun run lint`, `bun run test` and `bun run format:check` check everything. CI runs the same on every pull request. `scripts/release.sh <version>` tags a release, and the release workflow runs the checks, builds the tarball with `scripts/pack.sh` and publishes the GitHub release with it. `scripts/release.sh <version> --lite` does the same for the lite center.

## Licences

The repo is under the GNU Affero General Public License 3.0 ([LICENSE](LICENSE)), except `packages/crypto`, `packages/shared` and `packages/tsconfig`, which are MIT (each has its own `LICENSE`), because the Famic apps keep copies of their contract files.
