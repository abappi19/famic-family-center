# Famic family center

A family center is the small server a family's Famic apps talk to. It holds the encrypted messages until each phone collects them, the family's shared lists and money, and the invites. Everyone in the family joins it through an invite link from its owner. This repo is the center and `ffc`, the command that sets one up and updates it.

## Set one up

On a Linux or macOS machine:

```
curl -fsSL https://famic.axonpack.dev/install.sh | bash
```

The installer checks git and curl, installs Bun if it's missing, downloads this repo at its latest release into `~/famic-center/src`, installs the dependencies, and then asks where the center should run:

- **A Supabase project.** The free plan works. `ffc` installs the Supabase CLI if needed, logs you in, lists your projects and deploys the functions and migrations there. Guide: [apps/family-center/docs/deploy.md](apps/family-center/docs/deploy.md).
- **This machine.** Supabase's self-hosting setup runs in Docker here (Docker is installed on Linux if it's missing). Then you pick how phones reach it:
  - **Its own address**, when the machine has a public IP. Caddy gets a Let's Encrypt certificate. You don't need a domain: `ffc` offers a free `<ip>.sslip.io` name. Ports 80 and 443 must be free.
  - **Cloudflare Tunnel**, for a hostname on a domain in your Cloudflare account. `ffc` installs cloudflared, logs you in, creates the tunnel and its DNS record, and runs the tunnel in a container beside the stack.
  - **Tailscale Funnel**, for a free `<machine>.ts.net` address. Tailscale must be logged in, with Funnel allowed for the machine.

  Behind a router (no public IP) the tunnel and Funnel are the only choices, and the family can't send messages or sync while the machine sleeps. Guide: [apps/family-center/docs/server.md](apps/family-center/docs/server.md).

- **A VPS you can SSH into.** `ffc` checks it can log in with your key, shows the server's system and CPUs, and runs the same install line there. Its questions come up in your terminal.

It ends with the owner invite as a QR code and a link. Open it on your phone in Famic. Whoever uses it first becomes the family's owner.

Each step shows as one numbered line. A command's output appears only when the step fails, together with the reason and what to do.

To see the questions and checks without changing anything, add `--dry-run`:

```
curl -fsSL https://famic.axonpack.dev/install.sh | bash -s -- --dry-run
```

It prints the logins, tunnel and Funnel commands and the deploy steps it would run.

## Update

Run the same line again where you set the center up. It moves `~/famic-center/src` to the newest release, finds the center and updates it. The center's keys stay the same, so every phone stays joined.

## Without the installer

From a checkout:

```
bun install
bun packages/ffc-cli/src/cli.ts                 # the questions
bun packages/ffc-cli/src/cli.ts --help          # the flags, for scripts
```

Or with the Docker image, which carries Bun, the Supabase CLI, git, psql and the Docker CLI:

```
docker run -it --rm \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v "$HOME/famic-center:$HOME/famic-center" -e FFC_HOME="$HOME/famic-center" \
  -e SUPABASE_ACCESS_TOKEN \
  ghcr.io/abappi19/famic-family-center
```

The socket lets `ffc` start the stack on the host. The center's folder is mounted at the same path inside and out, because the host's Docker reads the compose files from it. A Supabase deploy needs a personal access token in `SUPABASE_ACCESS_TOKEN`, since `supabase login` can't save one in a container that is thrown away. The tunnel, Funnel and SSH choices need tools on the host, so use the install line for those.

## What's here

| Folder               | What it is                                                                   | Licence  |
| -------------------- | ---------------------------------------------------------------------------- | -------- |
| `packages/center`    | `@famic/center`: the API, its services, the Drizzle schema and migrations    | AGPL-3.0 |
| `apps/family-center` | The Supabase host: one Edge Function per API path, SQL migrations, config    | AGPL-3.0 |
| `packages/ffc-cli`   | `ffc`, the setup and update command                                          | AGPL-3.0 |
| `packages/crypto`    | `@famic/crypto`: key checks, the center's key, link sealing, media rules     | MIT      |
| `packages/shared`    | `@famic/shared`: the center contracts and the split, budget and summary math | MIT      |
| `packages/tsconfig`  | `@famic/tsconfig`: the TypeScript bases                                      | MIT      |

How the pieces fit, and the files the apps keep their own copy of: [ARCHITECTURE.md](ARCHITECTURE.md).

`bun run typecheck`, `bun run lint`, `bun run test` and `bun run format:check` check everything. CI runs the same on every pull request. `scripts/release.sh <version>` tags a release, and the release workflow publishes it: the GitHub release with `ffc.js`, and the image for amd64 and arm64.

## Licences

The repo is under the GNU Affero General Public License 3.0 ([LICENSE](LICENSE)), except `packages/crypto`, `packages/shared` and `packages/tsconfig`, which are MIT (each has its own `LICENSE`), because the Famic apps keep copies of their contract files.
