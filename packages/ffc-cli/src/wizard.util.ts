import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { confirm, intro, log, outro, select, spinner, text } from '@clack/prompts';

import { checkName, type Options } from './args.util.ts';
import { ffcHome } from './context.util.ts';
import { deploy } from './deploy.util.ts';
import { answer, check, fail, fromInstaller, tag } from './milestone.util.ts';
import { output } from './run.util.ts';
import type { Step } from './steps.util.ts';
import { prepareServer } from './wizard-server.util.ts';
import { prepareSupabase } from './wizard-supabase.util.ts';

type Target = { server: true; domain: string } | { server: false; ref: string };

const centerUrl = (t: Target) =>
  t.server ? `https://${t.domain}/functions/v1` : `https://${t.ref}.supabase.co/functions/v1`;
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
    const url = /^SUPABASE_PUBLIC_URL=https:\/\/(.+)$/m.exec(readFileSync(env, 'utf8'))?.[1];
    if (url) found.push({ server: true, domain: url });
  }
  return found;
}

async function runSteps(steps: Step[], lines: string[]) {
  for (const [i, step] of steps.entries()) {
    const s = spinner();
    const title = `${tag(3)} ${i + 1}/${steps.length} ${step.title}`;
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
  }
}

/** `ffc` with no arguments: milestones 5 to 8 of install.sh, or 1 to 4 on their own. */
export async function wizard(here: string) {
  output.quiet = true;
  if (!fromInstaller) intro('Famic family center');
  const saved = savedTargets();
  const names = await Promise.all(saved.map(centerName));
  const picked = answer(
    await select<Target | 'supabase' | 'server'>({
      message: `${tag(1)} Where should your family center run?`,
      options: [
        ...saved.map((t, i) => ({
          value: t,
          label: `Update ${names[i] ? `"${names[i]}"` : 'the center'} at ${where(t)}`,
        })),
        { value: 'supabase', label: 'A Supabase project', hint: 'the free plan works' },
        { value: 'server', label: 'My own server (VPS)', hint: 'Linux with Docker, this machine' },
      ],
    }),
  );

  let target: Target;
  if (picked === 'supabase') target = { server: false, ref: await prepareSupabase(process.env) };
  else if (picked === 'server') target = { server: true, domain: await prepareServer() };
  else {
    target = picked;
    if (!target.server) await prepareSupabase(process.env, target.ref);
  }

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
    ref: target.server ? undefined : target.ref,
    name,
    uploads: 'on',
    cap: 25,
    dry: false,
    yes: true,
  };
  const lines: string[] = [];
  log.step(`${tag(3)} Deploy to ${where(target)}`);
  await deploy(o, here, { log: (m) => lines.push(m), run: (steps) => runSteps(steps, lines) });
  const keep =
    fromInstaller || target.server ? ` Keep ${ffcHome()} safe: it holds the center's keys.` : '';
  outro(`${tag(4)} ${existing ? 'Updated' : 'Done'}.${keep}`);
}
