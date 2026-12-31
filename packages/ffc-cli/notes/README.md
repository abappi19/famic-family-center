# ffc-cli — notes

Scope: the command that deploys a family center. Usage and errors are in the package
[README](../README.md).

Connected to: [family-center](../../../apps/family-center/notes/README.md) (what it deploys),
[@famic/center](../../center/notes/center.md), the web site-and-join
page (the owner invite link it prints), the phone's centers
note (the owner scans that link).

- [x] The install line is the only user-facing entry point: `ffc.js` has no `deploy` or `local-keys` command and no flags except `--dry-run`
- [x] The deploy to your own Supabase project, with the family name, uploads and `--dry-run`
- [x] Contributors: `bun run dev deploy --local` (and `local-keys`, from `local.sh up`) run from `src/dev.ts`, which `ffc.js` doesn't contain
- [x] Ends by reserving the owner invite and printing a QR code and the join link; says so when a
      family already exists
- [x] A rerun is safe: migrations skip what's applied and the keys are kept
- [x] `ffc` with no arguments asks where the center runs (a Supabase project or your own
      server), checks and offers to install what's missing, asks only what it can't find, and shows
      one spinner line per step; a center that already answers is updated with its keys kept
- [x] "This machine": Supabase's self-hosting compose setup in Docker with Caddy
      for HTTPS, the same functions and migrations, realtime trusting the center key
      (`API_JWT_JWKS`), checked with a test join
- [x] "This machine" picks how phones reach it: Caddy with a public IP (ports and DNS checked),
      Cloudflare Tunnel (a cloudflared container), or Tailscale Funnel; "A VPS I can SSH into" runs
      the install line there over `ssh -t`; `ffc --dry-run` prints what it would change
- [x] The installer (`curl -fsSL https://famic.axonpack.dev/install.sh | bash`) installs Bun,
      downloads the latest release tarball, checks its sha256 and runs `bun ffc.js` from it, as one
      list of numbered milestones
- [x] Releases: `scripts/release.sh <version>` bumps and pushes the tag, and the release workflow
      runs the checks, builds the tarball (`scripts/pack.sh`) and creates the GitHub release with
      it; `--local` does it from this machine instead. CI runs the checks on
      every pull request and push to main
- [ ] Planned: the hosted run end to end, with the owner invite made by the setup token
      (famic-experience plan, P1)

## How it works

It runs on the owner's computer and drives the Supabase CLI with their own login, so the center's
keys are made locally and go only to their project. famic never sees the token.
