#!/usr/bin/env bash
# Starts a release:
#   scripts/release.sh <version>                       bump, tag v<version>, push; CI releases it
#   scripts/release.sh <version> --local [--no-image]  the whole release from this machine
# CI (.github/workflows/release.yml) runs the checks, creates the GitHub release with ffc.js and pushes
# ghcr.io/abappi19/famic-family-center:<version> and :latest. --local does the same here, as a
# fallback: it needs gh logged in, and podman (or docker) logged in to ghcr.io with write:packages
# unless --no-image. Never both for one version.
set -euo pipefail
ver="${1:-}"
[ -n "$ver" ] || { echo "usage: $0 <version> [--local [--no-image]]" >&2; exit 1; }
shift
local=0
image=1
for a in "$@"; do
  case "$a" in
    --local) local=1 ;;
    --no-image) image=0 ;;
    *) echo "unknown flag $a" >&2; exit 1 ;;
  esac
done
cd "$(dirname "$0")/.."
REPO=abappi19/famic-family-center
IMAGE=ghcr.io/$REPO
[ -z "$(git status --porcelain)" ] || { echo "the tree has changes; commit them first" >&2; exit 1; }

have=$(sed -n 's/^  "version": "\(.*\)",$/\1/p' packages/ffc-cli/package.json)
if [ "$have" != "$ver" ]; then
  sed -i.bak "s/^  \"version\": \"$have\",$/  \"version\": \"$ver\",/" packages/ffc-cli/package.json
  rm packages/ffc-cli/package.json.bak
  git commit -q -m "chore: release v$ver" packages/ffc-cli/package.json
fi
if [ "$local" = 0 ]; then
  git tag -a "v$ver" -m "v$ver"
  git push -q origin HEAD "v$ver"
  echo "CI releases it: https://github.com/$REPO/actions/workflows/release.yml"
  exit 0
fi

bun install --frozen-lockfile
(cd packages/ffc-cli && bun run bundle)
git push -q origin HEAD
# The release makes the tag on GitHub, so the release already exists when the tag's workflow starts,
# and the workflow skips it.
gh release create "v$ver" packages/ffc-cli/dist/ffc.js -R "$REPO" --target "$(git rev-parse HEAD)" \
  --title "v$ver" --notes "Set up or update a Famic family center:

\`\`\`
curl -fsSL https://famic.axonpack.dev/install.sh | bash
\`\`\`

\`ffc.js\` is the same CLI in one file. Run \`bun ffc.js\` from the root of a checkout of this tag."

if [ "$image" = 1 ]; then
  OCI=$(command -v podman || command -v docker)
  "$OCI" build -t "$IMAGE:$ver" -t "$IMAGE:latest" .
  "$OCI" push "$IMAGE:$ver"
  "$OCI" push "$IMAGE:latest"
fi
echo "https://github.com/$REPO/releases/tag/v$ver"
