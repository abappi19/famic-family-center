import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { confirm, log, password, select, text } from '@clack/prompts';

import { ffcHome } from './context.util.ts';
import { accessToken, ensureRealtimePrivate } from './hosted-key.util.ts';
import { act, answer, check, fail, tag, wizardRun } from './milestone.util.ts';
import { exec } from './run.util.ts';
import { TURN_HOST, TURN_SECRET } from './secrets.const.ts';
import { readEnvFile, saveRelay } from './state.util.ts';

const version = (bin: string, ...args: string[]) => {
  const r = spawnSync(bin, args, { encoding: 'utf8' });
  return r.status === 0 ? (r.stdout.match(/\d+\.\d+(\.\d+)?/)?.[0] ?? '') : null;
};

/** Brew on a Mac that has it, else Bun's global install (install.sh puts ~/.bun/bin on PATH). */
async function installSupabase() {
  const brew = process.platform === 'darwin' && version('brew', '--version') !== null;
  const [bin, ...args] = brew
    ? ['brew', 'install', 'supabase/tap/supabase']
    : ['bun', 'add', '-g', 'supabase'];
  const fix = 'Install it (supabase.com/docs/guides/cli/getting-started), then run this again.';
  await exec(bin as string, args, process.env).catch((e: Error) => {
    throw new Error(`Installing the Supabase CLI failed: ${e.message}\n${fix}`);
  });
  const v = version('supabase', '--version');
  if (v === null) throw new Error(`The Supabase CLI is installed but not on PATH. ${fix}`);
  return v;
}

/**
 * Milestone 2 for a Supabase project: the CLI (installed if missing), the login, the project
 * (unless `known`), and the database password unless SUPABASE_DB_PASSWORD is set.
 */
export async function prepareSupabase(env: NodeJS.ProcessEnv, known?: string): Promise<string> {
  await check(2, 'Checking the Supabase CLI', async () => {
    const v = version('supabase', '--version');
    if (v !== null) return `Supabase CLI ${v} found`;
    if (wizardRun.dry) return 'Supabase CLI missing. Dry run, not installed';
    return `Supabase CLI ${await installSupabase()} installed`;
  });
  if (accessToken()) log.success(`${tag(2)} Logged in to Supabase`);
  else {
    log.info(
      `${tag(2)} No Supabase account yet? Sign up free at https://supabase.com/dashboard/sign-up, then continue here.`,
    );
    if (
      !act(
        2,
        'Log in to Supabase: your browser opens; come back when it says you are done',
        'supabase',
        ['login'],
      )
    )
      fail('Logging in to Supabase failed. Run supabase login, then run the same line again.');
  }
  const ref = known ?? (await askProject(env));
  await turnOffRealtimePublicAccess(ref);
  await askDbPassword(ref, env);
  await askRelay(ref);
  return ref;
}

/**
 * Optional call relay (TURN). Without one, calls connect directly and fail on some networks. A rerun
 * offers what the last run saved; answering no clears it.
 */
async function askRelay(ref: string) {
  if (wizardRun.dry) return log.info(`${tag(2)} Dry run: would ask about a call relay (TURN)`);
  const file = join(ffcHome(), `.hosted-${ref}.env`);
  const had = readEnvFile(file);
  const yes = answer(
    await confirm({
      message: `${tag(2)} Calls work best with a relay (TURN). Do you have one? You need its host and shared secret.`,
      initialValue: !!had[TURN_HOST],
    }),
  );
  if (!yes) return saveRelay(file, null);
  const host = answer(
    await text({
      message: `${tag(2)} The relay's host, like turn.example.com or 203.0.113.7`,
      initialValue: had[TURN_HOST],
      validate: (v) =>
        /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(v?.trim() ?? '')
          ? undefined
          : 'Type a host name or IP address.',
    }),
  ).trim();
  const secret = answer(
    await password({
      message: `${tag(2)} Its shared secret (coturn's static-auth-secret)${had[TURN_SECRET] ? '. Press Enter to keep the saved one' : ''}`,
      validate: (v) => (v || had[TURN_SECRET] ? undefined : 'The relay needs its secret.'),
    }),
  );
  saveRelay(file, { host, secret: secret || (had[TURN_SECRET] as string) });
}

/** Only a password the database refused counts as wrong; a network error says nothing about it. */
export const passwordRefused = (output: string) =>
  /password authentication failed|failed SASL auth|28P01/i.test(output);

/** Lists the project's migrations with the password in `env`: the cheapest call that logs in. */
function dbPasswordWorks(ref: string, env: NodeJS.ProcessEnv): boolean {
  const dir = mkdtempSync(join(tmpdir(), 'ffc-pw-'));
  try {
    mkdirSync(join(dir, 'supabase'));
    const r = spawnSync('supabase', ['migration', 'list', `--remote=${ref}`, '--workdir', dir], {
      env,
      encoding: 'utf8',
      timeout: 60_000,
    });
    return r.status === 0 || !passwordRefused(`${r.stdout}${r.stderr}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The database password, from SUPABASE_DB_PASSWORD or the question, checked; three tries. */
async function askDbPassword(ref: string, env: NodeJS.ProcessEnv) {
  for (let left = 3; left > 0; left--) {
    if (!env.SUPABASE_DB_PASSWORD)
      env.SUPABASE_DB_PASSWORD = answer(
        await password({
          message: `${tag(2)} The project's database password (the one you chose when you made the project; reset it in Project Settings, Database)`,
          validate: (v) =>
            v ? undefined : 'The database password is needed to push the migrations.',
        }),
      );
    if (wizardRun.dry || dbPasswordWorks(ref, env)) return;
    delete env.SUPABASE_DB_PASSWORD;
    log.error(`${tag(2)} Supabase refused that password. ${left - 1} tries left.`);
  }
  fail('The database password was wrong three times. Reset it in Project Settings, Database.');
}

/**
 * "Allow public access" in Realtime settings must be off. The Management API sets it; if it
 * refuses (a token without that right), the dashboard link is printed and the run waits for Enter.
 */
async function turnOffRealtimePublicAccess(ref: string) {
  if (wizardRun.dry)
    return log.info(`${tag(2)} Dry run: would turn off Realtime "Allow public access"`);
  try {
    const did = await ensureRealtimePrivate(ref, accessToken() ?? '');
    log.success(
      `${tag(2)} Realtime public access ${did === 'set' ? 'turned off' : 'was already off'}`,
    );
  } catch (e) {
    log.warn(
      `${tag(2)} Couldn't turn off Realtime public access (${(e as Error).message.split(':')[0]}). Turn it off yourself:\n` +
        `https://supabase.com/dashboard/project/${ref}/realtime/settings\n` +
        'Switch "Allow public access" off and save.',
    );
    answer(await confirm({ message: `${tag(2)} Press Enter once it is off` }));
  }
}

async function askProject(env: NodeJS.ProcessEnv): Promise<string> {
  const r = spawnSync('supabase', ['projects', 'list', '-o', 'json'], { env, encoding: 'utf8' });
  let projects: { ref: string; name: string; region?: string }[] = [];
  try {
    projects = JSON.parse(r.stdout || '[]');
  } catch {
    /* falls back to pasting the ref */
  }
  const PASTE = '';
  if (!projects.length)
    log.info(
      `${tag(2)} No project yet? Create one at https://supabase.com/dashboard/new. Pick the region closest to your family, and save the database password you set: the next questions ask for it.`,
    );
  const picked = projects.length
    ? answer(
        await select({
          message: `${tag(2)} Which Supabase project?`,
          options: [
            ...projects.map((p) => ({
              value: p.ref,
              label: p.name,
              hint: `${p.ref}, ${p.region ?? ''}`,
            })),
            { value: PASTE, label: 'Another project (paste its ref)' },
          ],
        }),
      )
    : PASTE;
  return (
    picked ||
    answer(
      await text({
        message: `${tag(2)} Project ref (the 20 letters in supabase.com/dashboard/project/<ref>)`,
        validate: (v) =>
          /^[a-z]{20}$/.test(v?.trim() ?? '') ? undefined : 'That is not a project ref.',
      }),
    ).trim()
  );
}
