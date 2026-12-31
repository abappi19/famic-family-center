# ffc-cli — notes

Scope: the command that deploys a family center. Usage and errors are in the package
[README](../README.md).

Connected to: [family-center](../../../apps/family-center/notes/README.md) (what it deploys),
[@famic/center](../../center/notes/center.md), the web site-and-join
page (the owner invite link it prints), the phone's centers
note (the owner scans that link).

- [x] `ffc deploy --project-ref <ref>` deploys to your own Supabase project
- [x] `ffc deploy --local` deploys to the local stack and restarts the functions with its secrets
- [x] `ffc local-keys` makes the local realtime signing key
- [x] `--name`, `--uploads`, `--upload-cap`, `--drizzle` and `--dry-run`
- [x] `--fcm-service-account` checks the Firebase key and sets it as a function secret, for push
      from your own center
- [x] Ends by reserving the owner invite and printing a QR code and the join link; says so when a
      family already exists
- [x] A rerun is safe: migrations skip what's applied and the keys are kept
- [x] `ffc` with no arguments asks where the center runs (a Supabase project or your own
      server), checks and offers to install what's missing, asks only what it can't find, and shows
      one spinner line per step; a center that already answers is updated with its keys kept
- [x] `ffc deploy --server [--domain]`: Supabase's self-hosting compose setup in Docker with Caddy
      for HTTPS, the same functions and migrations, realtime trusting the center key
      (`API_JWT_JWKS`), checked with a test join
- [x] "This machine" picks how phones reach it: Caddy with a public IP (ports and DNS checked),
      Cloudflare Tunnel (a cloudflared container), or Tailscale Funnel; "A VPS I can SSH into" runs
      the install line there over `ssh -t`; `ffc --dry-run` prints what it would change
- [x] The installer (`curl -fsSL https://famic.axonpack.dev/install.sh | bash`) clones this repo
      at its latest release tag, installs Bun and the dependencies, and runs `ffc`, as one list of
      numbered milestones
- [x] Releases: `scripts/release.sh <version>` bumps and pushes the tag, and the release workflow
      runs the checks, creates the GitHub release with `ffc.js` and pushes the image for amd64 and
      arm64; `--local [--no-image]` does it all from this machine instead. CI runs the checks on
      every pull request and push to main
- [ ] Planned: the hosted run end to end, with the owner invite made by the setup token
      (famic-experience plan, P1)

## How it works

It runs on the owner's computer and drives the Supabase CLI with their own login, so the center's
keys are made locally and go only to their project. famic never sees the token.
