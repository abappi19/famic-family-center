import { cpSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Context } from './context.util.ts';

/** Copies config, functions and both sets of migrations into the temp workdir. */
export function stage(c: Context) {
  const target = join(c.staged, 'supabase');
  mkdirSync(join(target, 'migrations'), { recursive: true });
  cpSync(join(c.pkgRoot, 'config.jsonc'), join(target, 'config.jsonc'));
  // The CLI reads `signing_keys_path` for remote commands too. A hosted deploy gets an empty list,
  // so the local stack's private keys never leave this machine (step 7 imports the realtime key).
  if (c.local)
    cpSync(join(c.pkgRoot, '.local-signing-keys.json'), join(target, '.local-signing-keys.json'));
  else writeFileSync(join(target, '.local-signing-keys.json'), '[]');
  cpSync(join(c.pkgRoot, 'functions'), join(target, 'functions'), { recursive: true });
  const drizzle = c.drizzleDir
    ? readdirSync(c.drizzleDir)
        .filter((f) => f.endsWith('.sql'))
        .sort()
    : [];
  // Dated early, so the Drizzle tables exist before the Supabase-specific migrations run.
  drizzle.forEach((f, i) =>
    cpSync(
      join(c.drizzleDir as string, f),
      join(target, 'migrations', `2026010100${String(i).padStart(4, '0')}_drizzle_${f}`),
    ),
  );
  for (const f of readdirSync(join(c.pkgRoot, 'migrations')))
    cpSync(join(c.pkgRoot, 'migrations', f), join(target, 'migrations', f));
}
