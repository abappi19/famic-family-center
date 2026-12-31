import { spawnSync } from 'node:child_process';

import { confirm, log, password, select, text } from '@clack/prompts';

import { accessToken, ensureRealtimePrivate } from './hosted-key.util.ts';
import { act, answer, check, fail, tag, wizardRun } from './milestone.util.ts';
import { exec } from './run.util.ts';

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
  if (env.SUPABASE_DB_PASSWORD)
    log.success(`${tag(2)} Database password from SUPABASE_DB_PASSWORD`);
  else
    env.SUPABASE_DB_PASSWORD = answer(
      await password({
        message: `${tag(2)} The project's database password (Project Settings, Database)`,
        validate: (v) =>
          v ? undefined : 'The database password is needed to push the migrations.',
      }),
    );
  return ref;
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
