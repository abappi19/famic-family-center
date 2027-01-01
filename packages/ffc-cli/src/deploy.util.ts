import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';

import { checkName, type Options } from './args.util.ts';
import { makeContext } from './context.util.ts';
import { editionFor } from './edition.util.ts';
import { liteSteps } from './lite-steps.util.ts';
import { ensureLocalSigningKey } from './local-keys.util.ts';
import { show } from './run.util.ts';
import { serverSteps } from './server-steps.util.ts';
import { deploySteps, type Step } from './steps.util.ts';

/** `<public ip>.sslip.io`, a name that resolves to this server with no domain to buy. */
export async function publicIpDomain(): Promise<string> {
  const res = await fetch('https://api.ipify.org', { signal: AbortSignal.timeout(5000) });
  const ip = (await res.text()).trim();
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip))
    throw new Error(
      "Cannot find this server's public IP address. Type the domain in the questions.",
    );
  return `${ip}.sslip.io`;
}

type Ui = { log: (m: string) => void; run: (steps: Step[]) => Promise<void> };

const plain: Ui = {
  log: console.log,
  run: async (steps) => {
    for (const s of steps) {
      console.log(`\n> ${s.title}`);
      await s.run();
      await s.after?.();
    }
  },
};

/** One deploy (or `local-keys`), from checked options; the wizard passes its own `ui`. */
export async function deploy(o: Options, here: string, ui = plain) {
  if (o.command === 'deploy' && !o.name) {
    if (!process.stdin.isTTY) throw new Error('--name is required when there is no terminal.');
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      o.name = checkName(await rl.question('Family name (the center takes it too): '));
    } finally {
      rl.close();
    }
  }
  if (o.server) {
    // Checked even when --edition or the wizard chose it: lite can't run off Linux, full under 1 GB.
    const picked = editionFor(o.edition);
    if (!o.edition) ui.log(picked.reason);
    o.edition = picked.edition;
  }
  if (o.server && !o.domain) o.domain = await publicIpDomain();
  const staged = o.dry ? '<staged-workdir>' : mkdtempSync(join(tmpdir(), 'famic-center-'));
  try {
    const c = makeContext(o, here, staged);
    if (o.command === 'local-keys') return void ensureLocalSigningKey(c.projectDir);
    const steps = o.server
      ? o.edition === 'lite'
        ? liteSteps(c, ui.log)
        : serverSteps(c, ui.log)
      : deploySteps(c, ui.log);
    if (!o.dry) return await ui.run(steps);
    steps.forEach((s, i) => {
      console.log(`${i + 1}. ${s.title}`);
      if (s.cmd) console.log(`   $ ${show(s.cmd)}`);
      if (s.note) console.log(`   ${s.note}`);
    });
  } finally {
    if (!o.dry) rmSync(staged, { recursive: true, force: true });
  }
}
