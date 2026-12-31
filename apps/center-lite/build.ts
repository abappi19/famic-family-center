/**
 * Compiles the lite center into one executable per Linux architecture, with Bun inside, and writes
 * a `.sha256` for each plus `lite.json`, the pointer `ffc` reads from the `lite-latest` release.
 * `bun build.ts [x64] [arm64]` (both by default). The Drizzle migrations ride along as data
 * (`src/migrations.macro.ts`). `FAMIC_VERSION` overrides the version from `package.json`.
 */
import { $ } from 'bun';
import { join } from 'node:path';

import pkg from './package.json';

const version = process.env.FAMIC_VERSION || pkg.version;
const arches = process.argv.slice(2).length ? process.argv.slice(2) : ['x64', 'arm64'];
const dist = join(import.meta.dir, 'dist');
const assets: Record<string, { name: string; sha256: string }> = {};

for (const arch of arches) {
  const name = `famic-center-lite-${version}-linux-${arch}`;
  const outfile = join(dist, name);
  await $`bun build ${join(import.meta.dir, 'src/index.ts')} --compile --minify --target=bun-linux-${arch} --compile-exec-argv=--smol --no-compile-autoload-dotenv --no-compile-autoload-bunfig --define process.env.FAMIC_VERSION=${JSON.stringify(version)} --outfile ${outfile}`.quiet();
  const sha256 = new Bun.CryptoHasher('sha256')
    .update(await Bun.file(outfile).bytes())
    .digest('hex');
  await Bun.write(`${outfile}.sha256`, `${sha256}  ${name}\n`);
  assets[`linux-${arch}`] = { name, sha256 };
  console.log(`${name}: ${(Bun.file(outfile).size / 1024 / 1024).toFixed(0)} MB`);
}

await Bun.write(
  join(dist, 'lite.json'),
  `${JSON.stringify({ version, tag: `lite-v${version}`, assets }, null, 2)}\n`,
);
