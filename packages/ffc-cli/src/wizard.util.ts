import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { confirm, intro, log, outro, select, spinner, text } from '@clack/prompts';

import { checkName, type Options, type Reach } from './args.util.ts';
import { ffcHome } from './context.util.ts';
import { deploy } from './deploy.util.ts';
import { editionFor, type Edition } from './edition.util.ts';
import { savedLite } from './lite-steps.util.ts';
import { has } from './machine.util.ts';
import { answer, check, fail, fromInstaller, tag, wizardRun } from './milestone.util.ts';
import { output } from './run.util.ts';
import type { Step } from './steps.util.ts';
import { prepareDocker, prepareServer } from './wizard-server.util.ts';
import { viaSsh } from './wizard-ssh.util.ts';
import { prepareSupabase } from './wizard-supabase.util.ts';

type Target =
  | { server: true; domain: string; reach: Reach; edition: Edition }
  | { server: false; ref: string };

const centerUrl = (t: Target) =>
  !t.server
    ? `https://${t.ref}.supabase.co/functions/v1`
    : t.edition === 'lite'
      ? `https://${t.domain}`
      : `https://${t.domain}/functions/v1`;
const where = (t: Target) => (t.server ? t.domain : `Supabase project ${t.ref}`);

/** The center's name, when one already answers at that address. */
async function centerName(t: Target): Promise<string | null> {
  const res = await fetch(`${centerUrl(t)}/famic-center`, {
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!res?.ok) return null;
  return ((await res.json().catch(() => ({}))) as { name?: string }).name ?? null;
}

/** Centers this computer set up before, from the state files in ffcHome(). */
function savedTargets(): Target[] {
  const home = ffcHome();
  const found: Target[] = existsSync(home)
    ? readdirSync(home).flatMap((f) => {
        const ref = /^\.hosted-([a-z]{20})\.env$/.exec(f)?.[1];
        return ref ? [{ server: false as const, ref }] : [];
      })
    : [];
  const env = join(home, 'server', '.env');
  if (existsSync(env)) {
    const stack = readFileSync(env, 'utf8');
    const url = /^SUPABASE_PUBLIC_URL=https:\/\/(.+)$/m.exec(stack)?.[1];
    const reach = (/^FAMIC_REACH=(\w+)$/m.exec(stack)?.[1] ?? 'caddy') as Reach;
    if (url) found.push({ server: true, domain: url, reach, edition: 'full' });
  }
  const lite = savedLite();
  if (lite) found.push({ server: true, ...lite, edition: 'lite' });
  return found;
}

async function runSteps(steps: Step[], lines: string[]) {
  for (const [i, step] of steps.entries()) {
    const s = spinner();
    // The last step is the owner invite and its QR: the run's final milestone.
    const n = i === steps.length - 1 ? 4 : 3;
    const title = `${tag(n)} ${i + 1}/${steps.length} ${step.title}`;
    s.start(title);
    try {
      await step.run();
    } catch (e) {
      s.error(title);
      fail(
        `${(e as Error).message}\nFix that, then run this again: finished steps are skipped or kept.`,
      );
    }
    s.stop(title);
    if (lines.length) log.message(lines.splice(0).join('\n'));
    await step.after?.();
    if (lines.length) log.message(lines.splice(0).join('\n'));
  }
}

/** `ffc` with no arguments: milestones 4 to 7 of install.sh, or 1 to 4 on their own. */
export async function wizard(here: string, dry = false) {
  output.quiet = true;
  wizardRun.dry = dry;
  if (!fromInstaller) intro('Famic family center');
  const saved = savedTargets();
  const names = await Promise.all(saved.map(centerName));
  const picked = answer(
    await select<Target | 'supabase' | 'server' | 'ssh'>({
      message: `${tag(1)} Where should your family center run?`,
      options: [
        ...saved.map((t, i) => ({
          value: t,
          label: `Update ${names[i] ? `"${names[i]}"` : 'the center'} at ${where(t)}`,
        })),
        { value: 'supabase', label: 'A Supabase project', hint: 'the free plan works' },
        {
          value: 'server',
          label: 'This machine',
          hint: 'the lite center under 1.5 GB of memory, else Supabase in Docker',
        },
        { value: 'ssh', label: 'A VPS I can SSH into', hint: 'runs this same setup there' },
      ],
    }),
  );

  if (picked === 'ssh') return viaSsh();
  let target: Target;
  if (picked === 'supabase') target = { server: false, ref: await prepareSupabase(process.env) };
  else if (picked === 'server') {
    let edition = 'full' as Edition;
    await check(1, 'Checking this machine', () => {
      const choice = editionFor();
      edition = choice.edition;
      return choice.reason;
    });
    target = { server: true, edition, ...(await prepareServer(edition === 'lite')) };
  } else {
    target = picked;
    if (!target.server) await prepareSupabase(process.env, target.ref);
    else if (target.edition === 'full') await prepareDocker();
  }
  // Lite: about 40 MB back on a cloud image, asked once per run.
  const trim =
    target.server &&
    target.edition === 'lite' &&
    has('snap') &&
    answer(
      await confirm({
        message: `${tag(2)} Turn off snapd and the SSM agent to free about 40 MB? The center doesn't use them.`,
        initialValue: true,
      }),
    );

  let existing: string | null = null;
  await check(2, `Looking for a center at ${where(target)}`, async () => {
    existing = await centerName(target);
    return existing ? `Found "${existing}": updating it keeps its keys` : 'No center there yet';
  });
  let name = existing ?? '';
  if (existing) {
    if (!answer(await confirm({ message: `${tag(2)} Update this center?` })))
      fail('Nothing was changed.');
  } else {
    name = answer(
      await text({
        message: `${tag(2)} Your family's name (the center takes it too)`,
        validate: (v) => {
          try {
            checkName(v ?? '');
          } catch (e) {
            return (e as Error).message;
          }
        },
      }),
    ).trim();
  }

  const o: Options = {
    command: 'deploy',
    local: false,
    server: target.server,
    domain: target.server ? target.domain : undefined,
    reach: target.server ? target.reach : 'caddy',
    edition: target.server ? target.edition : undefined,
    trim,
    ref: target.server ? undefined : target.ref,
    name,
    uploads: 'on',
    cap: 25,
    dry,
    yes: true,
  };
  const lines: string[] = [];
  log.step(
    `${tag(3)} Deploy to ${where(target)}${dry ? ' (dry run: the steps it would run)' : ''}`,
  );
  await deploy(o, here, { log: (m) => lines.push(m), run: (steps) => runSteps(steps, lines) });
  if (dry) return outro(`${tag(4)} Dry run done. Nothing was changed.`);
  const keep =
    fromInstaller || target.server ? ` Keep ${ffcHome()} safe: it holds the center's keys.` : '';
  outro(`${tag(4)} ${existing ? 'Updated' : 'Done'}.${keep}`);
}
