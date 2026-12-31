#!/usr/bin/env bash
# Starts a release:
#   scripts/release.sh <version>           bump, tag v<version>, push; CI releases it
#   scripts/release.sh <version> --local   the release from this machine
# CI (.github/workflows/release.yml) runs the checks, builds the tarball (scripts/pack.sh) and creates
# the GitHub release with it. --local does the same here, as a fallback: it needs gh logged in.
# Never both for one version.
set -euo pipefail
ver="${1:-}"
[ -n "$ver" ] || { echo "usage: $0 <version> [--local]" >&2; exit 1; }
shift
local=0
for a in "$@"; do
  case "$a" in
    --local) local=1 ;;
    *) echo "unknown flag $a" >&2; exit 1 ;;
  esac
done
cd "$(dirname "$0")/.."
REPO=abappi19/famic-family-center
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
bash scripts/pack.sh "$ver"
git push -q origin HEAD
# The release makes the tag on GitHub, so the release already exists when the tag's workflow starts,
# and the workflow skips it.
f="dist/famic-family-center-$ver.tar.gz"
gh release create "v$ver" "$f" "$f.sha256" -R "$REPO" --target "$(git rev-parse HEAD)" \
  --title "v$ver" --notes "Set up or update a Famic family center:

\`\`\`
curl -fsSL https://famic.axonpack.dev/install.sh | bash
\`\`\`

The installer downloads \`famic-family-center-$ver.tar.gz\`, checks it against the \`.sha256\` and runs \`bun ffc.js\` from it."
echo "https://github.com/$REPO/releases/tag/v$ver"
