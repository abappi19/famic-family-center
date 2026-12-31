/**
 * Compiles the lite center into one executable per Linux architecture, with Bun inside, and writes
 * a `.sha256` for each plus `lite.json`, the pointer `ffc` reads from the `lite-latest` release.
 * Each architecture also gets `famic-center-lite-<version>-linux-<arch>.tar.gz` (the binary and
 * `ffc.js`, with its `.sha256`), which install.sh downloads on a small server.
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
const sha256 = async (file: string) =>
  new Bun.CryptoHasher('sha256').update(await Bun.file(file).bytes()).digest('hex');
const ffc = join(dist, 'ffc.js');
await $`bun build ${join(import.meta.dir, '../../packages/ffc-cli/src/cli.ts')} --target bun --outfile ${ffc}`.quiet();

for (const arch of arches) {
  const name = `famic-center-lite-${version}-linux-${arch}`;
  const outfile = join(dist, name);
  await $`bun build ${join(import.meta.dir, 'src/index.ts')} --compile --minify --target=bun-linux-${arch} --compile-exec-argv=--smol --no-compile-autoload-dotenv --no-compile-autoload-bunfig --define process.env.FAMIC_VERSION=${JSON.stringify(version)} --outfile ${outfile}`.quiet();
  const sum = await sha256(outfile);
  await Bun.write(`${outfile}.sha256`, `${sum}  ${name}\n`);
  assets[`linux-${arch}`] = { name, sha256: sum };

  const stage = join(dist, `stage-${arch}`);
  await $`rm -rf ${stage} && mkdir -p ${stage} && cp ${outfile} ${stage}/famic-center && cp ${ffc} ${stage}/ffc.js`;
  const tarball = `${outfile}.tar.gz`;
  await $`COPYFILE_DISABLE=1 tar -czf ${tarball} -C ${stage} . && rm -rf ${stage}`;
  await Bun.write(`${tarball}.sha256`, `${await sha256(tarball)}  ${name}.tar.gz\n`);
  console.log(`${name}: ${(Bun.file(outfile).size / 1024 / 1024).toFixed(0)} MB`);
}

await $`rm -f ${ffc}`;
await Bun.write(
  join(dist, 'lite.json'),
  `${JSON.stringify({ version, tag: `lite-v${version}`, assets }, null, 2)}\n`,
);
