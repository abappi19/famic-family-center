#!/usr/bin/env bash
# Releases one version from this machine (there are no workflows):
#   scripts/release.sh <version> [--no-image]
# Tags v<version> and pushes the tag (the installer clones the newest tag), creates the GitHub release
# with ffc.js (the CLI in one file), then builds the Docker image and pushes
# ghcr.io/abappi19/famic-family-center:<version> and :latest. Needs a clean main, gh logged in, and
# podman (or docker) logged in to ghcr.io with a token that has write:packages. --no-image skips the
# image, for a release made before that token exists.
set -euo pipefail
ver="${1:-}"
image=1
[ "${2:-}" = "--no-image" ] && image=0
[ -n "$ver" ] || { echo "usage: $0 <version> [--no-image]" >&2; exit 1; }
cd "$(dirname "$0")/.."
REPO=abappi19/famic-family-center
IMAGE=ghcr.io/$REPO
[ -z "$(git status --porcelain)" ] || { echo "the tree has changes; commit them first" >&2; exit 1; }
have=$(sed -n 's/^  "version": "\(.*\)",$/\1/p' packages/ffc-cli/package.json)
[ "$have" = "$ver" ] || { echo "packages/ffc-cli is $have, not $ver" >&2; exit 1; }

bun install --frozen-lockfile
(cd packages/ffc-cli && bun run bundle)
git tag -a "v$ver" -m "v$ver"
git push origin "v$ver"
gh release create "v$ver" packages/ffc-cli/dist/ffc.js -R "$REPO" --title "v$ver" --notes "Set up or update a Famic family center:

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
