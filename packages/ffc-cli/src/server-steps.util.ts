import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { totalmem } from 'node:os';
import { join } from 'node:path';

import type { Context } from './context.util.ts';
import { realtimeTrustsKey } from './local-realtime.util.ts';
import { newToken } from './keys.util.ts';
import { exec } from './run.util.ts';
import { SETUP_TOKEN, trustProxy, TURN_SECRET } from './secrets.const.ts';
import {
  COMPOSE_PROJECT,
  composeOverride,
  OVERRIDE_FILE,
  realtimeJwks,
  setEnvLines,
  SMALL_SERVER_BYTES,
  stackSecrets,
  SUPABASE_DOCKER_REF,
} from './server-files.util.ts';
import { cronCheck, rlsSql, storageSql, vaultSql } from './sql.util.ts';
import { readEnvFile, resolveSecrets, writeEnvFile } from './state.util.ts';
import { inviteStep, prepareSteps, RETIRED_FUNCTIONS, type Step } from './steps.util.ts';

const FRONT = {
  caddy: ' and Caddy, which gets the certificate',
  tunnel: ' and the Cloudflare Tunnel',
  funnel: ', with the gateway on 127.0.0.1:8000 for Funnel',
};

/** What to check when the center doesn't answer at its public address; `logs` is how to read the tunnel's. */
export const REACH_FIX = {
  caddy: (d: string) => `Check that ${d} points at this server and ports 80 and 443 are open.`,
  tunnel: (d: string, logs = `docker logs ${COMPOSE_PROJECT}-cloudflared-1`) =>
    `Check the tunnel: ${logs}, and that ${d} routes to it in Cloudflare.`,
  funnel: () =>
    'Check Funnel with tailscale funnel status: it should proxy to the center on 127.0.0.1.',
};

export const DOCKER_INSTALL = 'curl -fsSL https://get.docker.com | sudo sh';

/**
 * Every step of `--server`: Supabase's own self-hosting setup in Docker, with the same functions and
 * migrations as a Supabase project, and Caddy for HTTPS. Rerunnable like `deploySteps`: the stack's
 * `.env` and the center's keys are made once and kept.
 */
export function serverSteps(c: Context, log = console.log): Step[] {
  const dir = c.serverDir;
  const envFile = join(dir, '.env');
  const compose = (args: string[], input?: string) =>
    exec(
      'docker',
      // -f, since COMPOSE_FILE in the .env is read relative to the current folder.
      [
        'compose',
        '-p',
        COMPOSE_PROJECT,
        '-f',
        join(dir, 'docker-compose.yml'),
        '-f',
        join(dir, OVERRIDE_FILE),
        ...args,
      ],
      c.env,
      input,
    );
  const psql = (sql: string) =>
    compose(
      [
        'exec',
        '-T',
        'db',
        'psql',
        '-h',
        'localhost',
        '-U',
        'postgres',
        '-d',
        'postgres',
        '-v',
        'ON_ERROR_STOP=1',
        '-At',
      ],
      sql,
    );
  let values: Record<string, string> = {};

  return [
    {
      title: 'Check Docker',
      note: '$ docker compose version',
      run: () => {
        if (
          spawnSync('docker', ['compose', 'version'], { env: c.env, stdio: 'ignore' }).status !== 0
        )
          throw new Error(`Install Docker: ${DOCKER_INSTALL}`);
        if (spawnSync('docker', ['info'], { env: c.env, stdio: 'ignore' }).status !== 0)
          throw new Error(
            'Docker is installed but this user cannot use it. Run as root, or join the docker group.',
          );
      },
    },
    ...prepareSteps(c),
    {
      title: `Get Supabase's self-hosting files (supabase/supabase@${SUPABASE_DOCKER_REF.slice(0, 7)})`,
      note: `into ${dir}, the first time only`,
      run: async () => {
        // ponytail: fetched once, so a rerun never moves Supabase under a running center. Moving it
        // on is a manual step until we need more.
        if (existsSync(join(dir, 'docker-compose.yml'))) return;
        if (spawnSync('git', ['--version'], { stdio: 'ignore' }).status !== 0)
          throw new Error('Install git (sudo apt-get install -y git), then run this again.');
        const src = join(dir, '.supabase-src');
        rmSync(src, { recursive: true, force: true });
        const git = (...args: string[]) => exec('git', ['-C', src, ...args], c.env);
        mkdirSync(src, { recursive: true });
        await git('init', '-q');
        await git('remote', 'add', 'origin', 'https://github.com/supabase/supabase.git');
        await git('sparse-checkout', 'set', 'docker');
        await git(
          'fetch',
          '-q',
          '--depth',
          '1',
          '--filter=blob:none',
          'origin',
          SUPABASE_DOCKER_REF,
        );
        await git('checkout', '-q', 'FETCH_HEAD');
        cpSync(join(src, 'docker'), dir, { recursive: true });
        rmSync(src, { recursive: true, force: true });
      },
    },
    {
      title: 'Make the secrets for Supabase and the center, keeping any made before',
      note: `${envFile} and ${c.secretsFile}; values are never printed`,
      run: () => {
        const have = readEnvFile(c.secretsFile);
        values = { ...resolveSecrets(have, c.centerUrl), TRUST_PROXY: trustProxy(c.reach) };
        // coturn runs only beside Caddy on a real address: a tunnel or Funnel carries no UDP.
        if (c.reach === 'caddy' && !c.domain?.includes(':'))
          values[TURN_SECRET] = have[TURN_SECRET] || newToken();
        writeEnvFile(c.secretsFile, values);

        const fresh = !existsSync(envFile);
        const text = readFileSync(fresh ? join(dir, '.env.example') : envFile, 'utf8');
        const stack = fresh ? stackSecrets() : {};
        const jwtSecret = stack.JWT_SECRET ?? readEnvFile(envFile).JWT_SECRET ?? '';
        const url = c.apiUrl;
        const next = setEnvLines(text, {
          ...stack,
          COMPOSE_FILE: `docker-compose.yml:${OVERRIDE_FILE}`,
          SUPABASE_PUBLIC_URL: url,
          API_EXTERNAL_URL: `${url}/auth/v1`,
          SITE_URL: url,
          FUNCTIONS_VERIFY_JWT: 'false',
          // Famic has its own accounts; Supabase Auth must not hand out sessions to anyone.
          DISABLE_SIGNUP: 'true',
          FAMIC_REALTIME_JWKS: realtimeJwks(values.FAMIC_REALTIME_JWK as string, jwtSecret),
          FAMIC_REACH: c.reach,
          // The wizard hands the tunnel's token over in the environment; a rerun keeps the saved one.
          ...(c.env.FAMIC_TUNNEL_TOKEN ? { FAMIC_TUNNEL_TOKEN: c.env.FAMIC_TUNNEL_TOKEN } : {}),
        });
        writeFileSync(envFile, next, { mode: 0o600 });
        writeFileSync(
          join(dir, OVERRIDE_FILE),
          composeOverride(c.domain as string, c.reach, totalmem() < SMALL_SERVER_BYTES),
        );
      },
    },
    {
      title: `Copy the functions (${c.functionNames.join(', ')}) into volumes/functions`,
      run: () => {
        for (const name of RETIRED_FUNCTIONS)
          rmSync(join(dir, 'volumes', 'functions', name), { recursive: true, force: true });
        for (const name of c.functionNames) {
          const to = join(dir, 'volumes', 'functions', name);
          mkdirSync(to, { recursive: true });
          copyFileSync(
            join(c.staged, 'supabase', 'functions', name, 'bundle.js'),
            join(to, 'bundle.js'),
          );
          // The edge runtime starts a function from its index.ts; the bundle is the real one.
          writeFileSync(join(to, 'index.ts'), "import './bundle.js';\n");
        }
      },
    },
    {
      title: `Start the stack${FRONT[c.reach]} (the first start downloads the images, which takes a few minutes)`,
      note: `$ docker compose -p ${COMPOSE_PROJECT} up -d --wait`,
      // A new setup token changes famic.env, so compose recreates the functions with it.
      run: async () => void (await compose(['up', '-d', '--wait', '--remove-orphans'])),
    },
    {
      title: 'Apply the migrations (app SQL, then the family center)',
      note: 'psql in the db container; applied versions are kept in supabase_migrations.schema_migrations',
      run: async () => {
        await psql(`create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, name text);`);
        const applied = new Set(
          (await psql('select version from supabase_migrations.schema_migrations;')).split('\n'),
        );
        const migrations = join(c.staged, 'supabase', 'migrations');
        for (const file of readdirSync(migrations).sort()) {
          const [version, ...rest] = file.replace(/\.sql$/, '').split('_');
          if (applied.has(version as string)) continue;
          const name = rest.join('_').replaceAll("'", "''");
          await psql(`begin;\n${readFileSync(join(migrations, file), 'utf8')}\n;
insert into supabase_migrations.schema_migrations (version, name) values ('${version}', '${name}');
commit;`);
          log(`Applied ${file}`);
        }
      },
    },
    {
      title: 'Store the cron URL and secret in Vault (the famic-retention job reads them)',
      run: async () => void (await psql(vaultSql(c.cronUrl, values.FAMIC_CRON_SECRET as string))),
    },
    {
      title: 'Enable row level security on every app table',
      run: async () => void (await psql(rlsSql)),
    },
    {
      title: `Storage bucket famic-attachments: ${c.uploads} (${c.cap} MB cap)`,
      run: async () => void (await psql(storageSql(c.uploads, c.cap))),
    },
    { title: 'Check pg_cron has the famic jobs', run: async () => void (await psql(cronCheck)) },
    {
      title: 'Check realtime trusts the center key',
      note: 'joins a device topic with a token the key signed, through the public address',
      run: async () => {
        const anon = readEnvFile(envFile).ANON_KEY ?? '';
        const trusted = await realtimeTrustsKey(
          c.apiUrl,
          anon,
          values.FAMIC_REALTIME_JWK as string,
        );
        if (trusted !== true)
          throw new Error(
            trusted === null
              ? `Realtime does not answer at ${c.apiUrl}. ${REACH_FIX[c.reach](c.domain as string)}`
              : 'Realtime refuses the center key. Check FAMIC_REALTIME_JWKS in the .env, then run this again.',
          );
      },
    },
    ...inviteStep(c, () => values[SETUP_TOKEN] as string, log),
  ];
}
