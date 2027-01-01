import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Context } from './context.util.ts';
import {
  accessToken,
  disableAuthSignup,
  ensureRealtimeKey,
  poolerUrl,
  projectRegion,
} from './hosted-key.util.ts';
import { ensureLocalSigningKey } from './local-keys.util.ts';
import { realtimeTrustsKey } from './local-realtime.util.ts';
import { restartLocalServe } from './local-serve.util.ts';
import {
  offerClaim,
  printOwnerInvite,
  printUnlinked,
  reserveOwnerInvite,
  type UnlinkedMember,
  unlinkedMembers,
  waitForHealth,
} from './owner-invite.util.ts';
import { type Cmd, output, supabase } from './run.util.ts';
import { SECRETS, SETUP_TOKEN, trustProxy, TURN_HOST, TURN_SECRET } from './secrets.const.ts';
import { cronCheck, rlsSql, storageSql, vaultSql } from './sql.util.ts';
import { stage } from './stage.util.ts';
import { readEnvFile, resolveSecrets, writeEnvFile } from './state.util.ts';

/** One-path functions that older releases deployed and `api` replaced; an update deletes them. */
export const RETIRED_FUNCTIONS = [
  'admin',
  'attachments',
  'auth',
  'calls',
  'devices',
  'envelopes',
  'families',
  'gifs',
  'health',
  'internal',
  'link-preview',
  'link-requests',
  'me',
  'sharing',
  'users',
  'v1',
];

export type Step = {
  title: string;
  cmd?: Cmd;
  note?: string;
  run: () => void | Promise<void>;
  /** Runs once the step is done and its output shown, so it may ask a question. */
  after?: () => Promise<void>;
};

/**
 * Every step of a deploy, in order, for `--dry-run` to print and the deploy to run. Rerunnable:
 * migrations skip what's applied, kept secrets are reused, the realtime key is imported once, and
 * the SQL steps replace what they made last time.
 */
export function deploySteps(c: Context, log = console.log): Step[] {
  const sh = (cmd: Cmd) => supabase(cmd, c.env);
  // `--yes` answers the Supabase CLI's own confirmation for hosted changes, which it can't ask for
  // when no one is at the terminal.
  const yes = c.yes && !c.local ? ['--yes'] : [];
  const at = (args: string[], dir = c.staged): Cmd => ({
    args: [...args, ...yes, '--workdir', dir],
  });
  const remote = c.local ? [] : ['--remote'];
  const query =
    (name: string, body: string): Step['run'] =>
    async () => {
      const file = join(c.staged, name);
      writeFileSync(file, body);
      await sh(at(['db', 'query', ...remote, '-f', file], c.local ? c.projectDir : c.staged));
    };
  let values: Record<string, string> = {};
  let keyChanged = false;
  const secretNames = SECRETS.map((s) => s.name).join(', ');
  const steps: Step[] = [];
  const add = (s: Step) => steps.push(s);

  add({
    title: 'Check the Supabase CLI',
    cmd: { args: ['--version'] },
    run: () => {
      if (spawnSync('supabase', ['--version'], { encoding: 'utf8' }).status !== 0)
        throw new Error(
          'Install the Supabase CLI: brew install supabase/tap/supabase (or see supabase.com/docs/guides/cli)',
        );
    },
  });
  steps.push(...prepareSteps(c, (changed) => (keyChanged = changed)));
  if (c.local)
    add({
      title: 'Check the local stack is running',
      cmd: at(['status'], c.projectDir),
      run: () => {
        const r = spawnSync('supabase', ['status', '--workdir', c.projectDir], {
          env: c.env,
          stdio: 'ignore',
        });
        if (r.status !== 0)
          throw new Error('The local stack is not running. Start it with scripts/local.sh up.');
      },
    });
  else {
    const link = at(['link', '--project-ref', c.ref as string]);
    add({
      title: 'Link the project (asks for the database password)',
      cmd: link,
      run: async () => void (await sh(link)),
    });
  }
  const push = at(['db', 'push', '--include-all', ...remote]);
  add({
    title: `Push migrations (${c.drizzleDir ? `Drizzle SQL from ${c.drizzleDir}` : 'no Drizzle SQL found'} + family center)`,
    cmd: push,
    run: async () => void (await sh(push)),
  });

  const setSecrets = at(['secrets', 'set', '--env-file', c.secretsFile]);
  add({
    title: `Make the secrets (${secretNames}), keeping the keys ${c.secretsFile} or the project already has`,
    cmd: c.local ? undefined : setSecrets,
    note: 'values are never printed',
    run: async () => {
      const have = readEnvFile(c.secretsFile);
      if (!c.local) {
        const out =
          spawnSync('supabase', ['secrets', 'list', '--workdir', c.staged], {
            env: c.env,
            encoding: 'utf8',
          }).stdout ?? '';
        for (const { name } of SECRETS)
          if (!(name in have) && new RegExp(`\\b${name}\\b`).test(out)) have[name] = '';
      }
      values = {
        ...resolveSecrets(have, c.centerUrl),
        TRUST_PROXY: trustProxy(c.local ? 'local' : 'hosted'),
      };
      // The relay the wizard asked about is kept as typed; resolveSecrets only knows the made ones.
      if (!c.local) for (const n of [TURN_HOST, TURN_SECRET]) if (have[n]) values[n] = have[n];
      // Devices send it as `x-region`, so the functions run next to the database, not the caller.
      const token = c.local ? null : accessToken();
      if (token) values.FAMIC_FUNCTION_REGION = await projectRegion(c.ref as string, token);
      // The functions reach the database through the transaction pooler. Without the password the
      // project keeps the DATABASE_URL it has (or Supabase's own SUPABASE_DB_URL).
      const password = c.env.SUPABASE_DB_PASSWORD;
      if (token && password) {
        values.DATABASE_URL = await poolerUrl(c.ref as string, password, token);
        values.DATABASE_SSL = 'true';
      }
      writeEnvFile(c.secretsFile, values);
      if (!c.local) await sh(setSecrets);
    },
  });

  if (c.local) {
    add({
      title: 'Check realtime trusts the center key; if not, restart the stack (data is kept)',
      note: 'joins a device topic with a token the key signed',
      run: async () => {
        const status = JSON.parse(
          spawnSync('supabase', ['status', '-o', 'json', '--workdir', c.projectDir], {
            env: c.env,
            encoding: 'utf8',
          }).stdout || '{}',
        ) as { ANON_KEY?: string };
        const jwk = values.FAMIC_REALTIME_JWK as string;
        if (
          keyChanged ||
          (await realtimeTrustsKey(c.apiUrl, status.ANON_KEY ?? '', jwk)) === false
        ) {
          // Realtime takes the key from the signing keys file only when its container is created.
          log('Restarting the local stack so realtime trusts the center key (data is kept)');
          await sh(at(['stop'], c.projectDir));
          await sh(at(['start'], c.projectDir));
        }
      },
    });
    add({
      title: `Restart the functions (${c.functionNames.join(', ')}) with those secrets`,
      cmd: at(['functions', 'serve', '--no-verify-jwt', '--env-file', c.secretsFile], c.projectDir),
      note: 'runs in the background; log in .local-functions.log',
      run: () => restartLocalServe(c.projectDir, c.secretsFile, c.env),
    });
  } else {
    add({
      title: 'Check the realtime signing key is in the project; import it if not',
      note: `GET, then POST if missing: https://api.supabase.com/v1/projects/${c.ref}/config/auth/signing-keys (SUPABASE_ACCESS_TOKEN or supabase login)`,
      run: async () => {
        const jwk = values.FAMIC_REALTIME_JWK;
        if (!jwk) {
          log(
            `The project has a realtime key this computer has no copy of (${c.secretsFile} is missing); leaving it.`,
          );
          return;
        }
        const token = accessToken();
        if (!token)
          throw new Error(
            'Run supabase login, or set SUPABASE_ACCESS_TOKEN, to check the realtime key.',
          );
        log(`Realtime key: ${await ensureRealtimeKey(c.ref as string, jwk, token)}`);
      },
    });
    add({
      title: 'Turn off Supabase Auth sign-ups (famic has its own accounts)',
      note: `PATCH https://api.supabase.com/v1/projects/${c.ref}/config/auth { disable_signup: true }`,
      run: async () => {
        const token = accessToken();
        if (!token)
          throw new Error('Run supabase login, or set SUPABASE_ACCESS_TOKEN, to update auth.');
        await disableAuthSignup(c.ref as string, token);
      },
    });
    const deploy = at(['functions', 'deploy', ...c.functionNames, '--no-verify-jwt', '--use-api']);
    add({
      title: `Deploy the functions (${c.functionNames.join(', ')})`,
      cmd: deploy,
      run: async () => void (await sh(deploy)),
    });
  }

  const q = (file: string) => at(['db', 'query', ...remote, '-f', `<${file}>`]);
  add({
    title: 'Store the cron URL and secret in Vault (the famic-retention job reads them)',
    cmd: q('vault.sql'),
    run: () => {
      const secret = values.FAMIC_CRON_SECRET;
      if (secret) return query('vault.sql', vaultSql(c.cronUrl, secret))();
      log('Kept the cron secret the project has; leaving the Vault entry as it is.');
    },
  });
  if (!c.local && !c.server)
    add({
      // After the Vault step: the cron job calls `api` now, not the `internal` function.
      title: `Delete the older one-path functions this release no longer ships (${RETIRED_FUNCTIONS.join(', ')}), if the project has them`,
      cmd: at(['functions', 'delete', '<name>']),
      note: 'only the ones the project has, from `supabase functions list`',
      run: async () => {
        // The delete command fails on a missing function, so ask what the project has first.
        const listed = await sh({
          args: ['functions', 'list', '-o', 'json', '--workdir', c.staged],
        });
        const have = new Set([...listed.matchAll(/"slug":\s*"([^"]+)"/g)].map((m) => m[1]));
        for (const name of RETIRED_FUNCTIONS)
          if (have.has(name)) await sh(at(['functions', 'delete', name]));
      },
    });
  add({
    title: 'Enable row level security on every app table',
    cmd: q('rls.sql'),
    run: query('rls.sql', rlsSql),
  });
  add({
    title: `Storage bucket famic-attachments: ${c.uploads} (${c.cap} MB cap)`,
    cmd: q('storage.sql'),
    note: storageSql(c.uploads, c.cap),
    run: query('storage.sql', storageSql(c.uploads, c.cap)),
  });
  add({
    title: 'Check pg_cron has the famic jobs',
    cmd: q('cron.sql'),
    run: query('cron.sql', cronCheck),
  });
  steps.push(...inviteStep(c, () => values[SETUP_TOKEN] as string, log));
  return steps;
}

/** Bundles the functions (in the repo; a release ships them bundled, without build.ts) and stages the project. */
export function prepareSteps(c: Context, keyChanged = (_changed: boolean) => {}): Step[] {
  const steps: Step[] = [];
  if (existsSync(c.buildScript))
    steps.push({
      title: `Bundle the functions (${c.functionNames.join(', ')})`,
      note: `$ bun ${c.buildScript}`,
      run: () => {
        if (
          spawnSync('bun', [c.buildScript], { stdio: output.quiet ? 'ignore' : 'inherit' })
            .status !== 0
        )
          throw new Error('Bundling the functions failed (needs Bun).');
      },
    });
  steps.push({
    title: 'Copy the functions and migrations to a temp folder',
    run: () => {
      // Before staging, which copies the signing keys file the local stack reads.
      if (c.local) keyChanged(ensureLocalSigningKey(c.projectDir));
      stage(c);
    },
  });
  return steps;
}

/** The last steps of every deploy: the center answers at its public address, then the owner invite. */
export function inviteStep(c: Context, setupToken: () => string, log = console.log): Step[] {
  // Members a rerun finds with no Google account, offered a sign-in link once the step is done.
  let unlinked: UnlinkedMember[] = [];
  return [
    {
      title: `Check the center answers at ${c.centerApi}`,
      note: `GET ${c.centerApi}/health`,
      run: async () => {
        if (!(await waitForHealth(c.centerApi)))
          throw new Error(`${c.centerApi}/health does not answer.`);
      },
    },
    {
      title: `Reserve the owner invite for "${c.name}" with the setup token, and print its link and QR`,
      note: `POST ${c.centerApi}/admin/api/v1/families`,
      run: async () => {
        // The base URL is what people type into Famic, which finds the API under it by itself.
        log(`\nFamily center address: ${c.apiUrl}`);
        const invite = await reserveOwnerInvite(c.centerApi, setupToken(), c.name);
        await printOwnerInvite(invite, c.centerApi, log);
        if (!invite)
          printUnlinked((unlinked = await unlinkedMembers(c.centerApi, setupToken())), log);
      },
      after: () => offerClaim(c.centerApi, setupToken(), unlinked, { log }),
    },
  ];
}
