#!/usr/bin/env node
// Contributors only, never shipped in ffc.js: `deploy --local` (a `supabase start` stack) and
// `local-keys`, which apps/family-center/scripts/local.sh calls. Users run the install line.
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseOptions } from './args.util.ts';
import { deploy } from './deploy.util.ts';

try {
  await deploy(parseOptions(process.argv.slice(2)), dirname(fileURLToPath(import.meta.url)));
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
