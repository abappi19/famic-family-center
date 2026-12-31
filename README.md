# Famic family center

A family center is the small server a family's Famic apps talk to. It holds the encrypted messages until each phone collects them, the family's shared lists and money, and the invites. Everyone in the family joins it through an invite link from its owner. This repo is the center and `ffc`, the command that sets one up and updates it.

## Set one up

On a Linux or macOS machine:

```
curl -fsSL https://famic.axonpack.dev/install.sh | bash
```

The installer checks git and curl, installs Bun if it's missing, downloads this repo at its latest release into `~/famic-center/src`, installs the dependencies, and then asks where the center should run:

- **A Supabase project.** The free plan works. `ffc` installs the Supabase CLI if needed, logs you in, lists your projects and deploys the functions and migrations there. Guide: [apps/family-center/docs/deploy.md](apps/family-center/docs/deploy.md).
- **Your own server.** Supabase's self-hosting setup runs in Docker on that machine, with Caddy for HTTPS. You don't need a domain: `ffc` offers a free `<ip>.sslip.io` name. Guide: [apps/family-center/docs/server.md](apps/family-center/docs/server.md).

It ends with the owner invite as a QR code and a link. Open it on your phone in Famic. Whoever uses it first becomes the family's owner.

Each step shows as one numbered line. A command's output appears only when the step fails, together with the reason and what to do.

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

The socket lets `deploy --server` start the stack on the host. The center's folder is mounted at the same path inside and out, because the host's Docker reads the compose files from it. A Supabase deploy needs a personal access token in `SUPABASE_ACCESS_TOKEN`, since `supabase login` can't save one in a container that is thrown away.

## What's here

| Folder               | What it is                                                                       | Licence  |
| -------------------- | -------------------------------------------------------------------------------- | -------- |
| `packages/center`    | `@famic/center`: the API, its services, the Drizzle schema and migrations        | AGPL-3.0 |
| `apps/family-center` | The Supabase host: one Edge Function per API path, SQL migrations, config        | AGPL-3.0 |
| `packages/ffc-cli`   | `ffc`, the setup and update command                                              | AGPL-3.0 |
| `packages/crypto`    | `@famic/crypto`: X3DH, the double ratchet, payloads, backups                     | MIT      |
| `packages/shared`    | `@famic/shared`: the money and date math and the center contracts the apps share | MIT      |
| `packages/tsconfig`  | `@famic/tsconfig`: the TypeScript bases                                          | MIT      |

`bun run typecheck`, `bun run lint`, `bun run test` and `bun run format:check` check everything.

## Licences

The repo is under the GNU Affero General Public License 3.0 ([LICENSE](LICENSE)), except `packages/crypto`, `packages/shared` and `packages/tsconfig`, which are MIT (each has its own `LICENSE`), because the Famic apps use them.
