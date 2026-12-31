# apps/center-lite — notes

Scope: the lite family center, the whole `@famic/center` in one Bun process for a server with
512 MB to 1.5 GB of memory. Postgres, Caddy and coturn run beside it from the system's packages,
set up by `ffc`.

Connected to: [@famic/center](../../../packages/center/notes/center.md) (the code it runs),
[ffc-cli](../../../packages/ffc-cli/notes/README.md) (installs and updates it), the server guide
([server.md](../../family-center/docs/server.md#the-lite-center)).

- [x] One process: the `/ws` socket and Bun's publish, files on the disk, rate limits in memory,
      push through the gateway, the link-request event stream (`src/index.ts`)
- [x] Runs the Drizzle migrations itself before it listens; the compiled binary carries them
      (`src/migrations.macro.ts`)
- [x] The retention pass at start and daily, the purge hourly (`src/timers.service.ts`)
- [x] At most 2 uploads in memory at once, a pool of 3 database connections, listens on
      `127.0.0.1` (`HOST`, `PORT`)
- [x] `build.ts`: one binary per Linux architecture (x64, arm64) with `--smol`, a `.sha256` each,
      a tarball of the binary and `ffc.js` for install.sh, and `lite.json`
- [x] Its own release: `lite-v<version>` tags from `scripts/release.sh <version> --lite`, built by
      `.github/workflows/release-lite.yml`, with `lite.json` on the fixed `lite-latest` release
- [x] Fits 512 MB: about 75 MB at rest for the whole server, about 210 MB at the measured peak
      ([capacity.md](../../family-center/docs/capacity.md#the-lite-center-fits))
- [ ] Planned: the load test on the real 512 MB box, then moving a center between lite and full

## Running it from a checkout

`DATABASE_URL=postgres://… FAMIC_CENTER_KEY=… FAMIC_PUBLIC_URL=https://… bun run start` here.
`bun build.ts [x64] [arm64]` writes `dist/`.
