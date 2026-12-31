import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import type { Options } from './args.util.ts';
import { litePaths } from './lite-files.util.ts';
import { localEnv } from './run.util.ts';

export type Context = Options & {
  /** The `supabase` folder: the release's copy next to `ffc.js`, or the repo's `apps/family-center/supabase`. */
  pkgRoot: string;
  projectDir: string;
  drizzleDir?: string;
  functionNames: string[];
  buildScript: string;
  apiUrl: string;
  /** The address a join link carries: the lite center's root, or Supabase's `<url>/functions/v1`. */
  centerUrl: string;
  /** Where the API answers: `centerUrl`, or `<centerUrl>/api` on Supabase, whose `api` function serves every path. */
  centerApi: string;
  cronUrl: string;
  /** A temp copy of the project the Supabase CLI runs in. */
  staged: string;
  /** Gitignored state: every secret this computer made for the center, reused by a redeploy. */
  secretsFile: string;
  /** Where `--server` keeps the Supabase stack: its compose files, `.env` and data. */
  serverDir: string;
  env: NodeJS.ProcessEnv;
};

/** The installer's folder (`install.sh` sets FFC_HOME): the releases, the server, the keys. */
export const ffcHome = () => process.env.FFC_HOME ?? join(homedir(), 'famic-center');
/** Where the lite center keeps its releases, keys, files and backups. */
export const liteHome = () => join(ffcHome(), 'lite');

export function makeContext(o: Options, here: string, staged: string): Context {
  const found = [
    // A release: ffc.js with supabase/ and drizzle/ beside it.
    join(here, 'supabase'),
    join(here, '..', 'supabase'),
    join(here, '..', '..', '..', 'apps', 'family-center', 'supabase'),
  ].find(existsSync);
  const lite = o.server && o.edition === 'lite';
  // The lite download holds ffc.js and the center binary only.
  if (!found && !lite)
    throw new Error(
      existsSync(join(here, 'famic-center'))
        ? 'This is the lite download, which sets up the lite center only. Run the install line with FFC_LITE=0 for the full one.'
        : 'Cannot find the supabase folder.',
    );
  const pkgRoot = found ?? join(here, 'supabase');
  const projectDir = dirname(pkgRoot);
  const drizzleDir = [
    o.drizzle && resolve(o.drizzle),
    join(projectDir, '..', '..', 'packages', 'center', 'drizzle', 'migrations'),
    join(projectDir, 'drizzle'),
  ].find((d): d is string => !!d && existsSync(d));
  const functionsDir = join(pkgRoot, 'functions');
  const apiUrl = o.local
    ? (o.apiUrl ?? 'http://127.0.0.1:54321')
    : o.server
      ? `https://${o.domain}`
      : `https://${o.ref}.supabase.co`;
  const serverDir = join(ffcHome(), 'server');
  // The lite center serves the API at the root; Supabase serves it under /functions/v1.
  const centerUrl = lite ? apiUrl : `${apiUrl}/functions/v1`;
  const centerApi = lite ? centerUrl : `${centerUrl}/api`;
  return {
    ...o,
    pkgRoot,
    projectDir,
    drizzleDir,
    // Every function folder: index.ts in the repo, only bundle.js in a release; `_shared` is not one.
    functionNames: existsSync(functionsDir)
      ? readdirSync(functionsDir).filter(
          (n) =>
            !n.startsWith('_') &&
            ['index.ts', 'bundle.js'].some((f) => existsSync(join(functionsDir, n, f))),
        )
      : [],
    // In the repo the bundles are built first; a release ships them built and has no build.ts.
    buildScript: join(projectDir, 'build.ts'),
    apiUrl,
    centerUrl,
    centerApi,
    // pg_cron runs inside the database container, which reaches the API through kong.
    cronUrl: o.local
      ? 'http://supabase_kong_family-center:8000/functions/v1/api'
      : o.server
        ? 'http://kong:8000/functions/v1/api'
        : centerApi,
    staged,
    // Beside the project, unless FFC_HOME says where (the installer keeps them out of its checkout,
    // which an update replaces).
    secretsFile: lite
      ? litePaths(liteHome()).env
      : o.server
        ? join(serverDir, 'famic.env')
        : join(
            process.env.FFC_HOME ?? projectDir,
            o.local ? '.local-secrets.env' : `.hosted-${o.ref}.env`,
          ),
    serverDir,
    env: o.local ? localEnv() : process.env,
  };
}
