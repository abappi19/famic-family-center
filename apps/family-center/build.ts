/**
 * Bundles each function (`supabase/functions/<name>/index.ts`) with everything it imports, npm
 * packages included, into `<name>/bundle.js`, the entrypoint `config.jsonc` names: `api`, which
 * serves every route, and the older one-path functions, each with only its own routes so it starts
 * as fast as before. The services'
 * extensionless imports are something the edge runtime's module graph doesn't follow, and a bundle
 * needs no `npm:` download at cold start. Run before `supabase functions serve` or `deploy`:
 * `bun run build` here, or `bun apps/family-center/build.ts`.
 */
import { builtinModules } from 'node:module';
import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, 'supabase', 'functions');
// The services use Node's globals; the edge runtime has them only as node: modules.
const banner = `import __process from 'node:process'; import { Buffer as __Buffer } from 'node:buffer';
import { setImmediate as __setImmediate, clearImmediate as __clearImmediate } from 'node:timers';
globalThis.process ??= __process; globalThis.Buffer ??= __Buffer;
globalThis.setImmediate ??= __setImmediate; globalThis.clearImmediate ??= __clearImmediate;`;

// postgres.js imports `net`, `tls` and friends without the `node:` prefix, which Deno requires.
const nodePrefix: Bun.BunPlugin = {
  name: 'node-prefix',
  setup(build) {
    const bare = new RegExp(`^(${builtinModules.join('|').replaceAll('/', '\\/')})$`);
    build.onResolve({ filter: bare }, ({ path }) => ({ path: `node:${path}`, external: true }));
  },
};

// A release (`scripts/pack.sh <version>`) stamps its version into the bundles, where the center
// reads it as `CENTER_VERSION`; a build from a checkout keeps the package version.
const define: Record<string, string> = process.env.FAMIC_VERSION
  ? { 'process.env.FAMIC_VERSION': JSON.stringify(process.env.FAMIC_VERSION) }
  : {};

const names = readdirSync(root).filter(
  (name) => !name.startsWith('_') && existsSync(join(root, name, 'index.ts')),
);
for (const name of names) {
  const result = await Bun.build({
    entrypoints: [join(root, name, 'index.ts')],
    outdir: join(root, name),
    naming: 'bundle.js',
    target: 'node',
    format: 'esm',
    minify: true,
    banner,
    define,
    plugins: [nodePrefix],
  });
  if (!result.success) {
    console.error(name, result.logs);
    process.exit(1);
  }
  console.log(`${name}: ${(result.outputs[0]!.size / 1024).toFixed(0)} KB`);
}
