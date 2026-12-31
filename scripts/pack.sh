#!/usr/bin/env bash
# Builds the release tarball: dist/famic-family-center-<version>.tar.gz and its .sha256.
# It holds what `bun ffc.js` needs to deploy every target with no checkout and no bun install:
#   ffc.js                               the CLI, one file
#   supabase/config.jsonc                the Supabase project config
#   supabase/migrations/*.sql            the family center's own migrations
#   supabase/functions/<name>/bundle.js  the functions, bundled, with <version> as the center's version
#   drizzle/*.sql                        @famic/center's generated migrations
# Run after bun install.
set -euo pipefail
ver="${1:?usage: $0 <version>}"
cd "$(dirname "$0")/.."
name="famic-family-center-$ver"
out="dist/$name"
rm -rf "$out" "dist/$name.tar.gz" "dist/$name.tar.gz.sha256"
mkdir -p "$out/supabase/migrations" "$out/drizzle"
FAMIC_VERSION="$ver" bun apps/family-center/build.ts
bun build packages/ffc-cli/src/cli.ts --target bun --outfile "$out/ffc.js"
src=apps/family-center/supabase
cp "$src/config.jsonc" "$out/supabase/"
cp "$src"/migrations/*.sql "$out/supabase/migrations/"
for f in "$src"/functions/*/bundle.js; do
  d="$out/supabase/functions/$(basename "$(dirname "$f")")"
  mkdir -p "$d" && cp "$f" "$d/"
done
cp packages/center/drizzle/migrations/*.sql "$out/drizzle/"
tar -czf "dist/$name.tar.gz" -C "$out" .
(cd dist && { sha256sum "$name.tar.gz" 2>/dev/null || shasum -a 256 "$name.tar.gz"; } > "$name.tar.gz.sha256")
echo "dist/$name.tar.gz"
