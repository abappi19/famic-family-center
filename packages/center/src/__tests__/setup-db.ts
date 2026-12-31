import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { randomBytes, scryptSync } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { vi } from 'vitest';

import * as schema from '../db/schema';

/**
 * Swaps the Postgres client for PGlite, an in-process Postgres, migrated with the same generated
 * migrations the server runs at boot. No Docker needed to test.
 */
/** Counts every query the code under test makes, for tests that assert how many a request costs. */
const queryCount = { value: 0 };
(globalThis as { __queryCount?: typeof queryCount }).__queryCount = queryCount;
const db = drizzle(new PGlite(), {
  schema,
  logger: { logQuery: () => void queryCount.value++ },
});
await migrate(db, {
  migrationsFolder: fileURLToPath(new URL('../../drizzle/migrations', import.meta.url)),
});

vi.mock('../db/client', () => ({ db, sql: null }));

// The fixtures give each test user its own address through cf-connecting-ip, the way the tunnel
// does, so per-address limits don't trip across unrelated tests.
process.env.TRUST_PROXY = 'cloudflare';

/**
 * Hashing is what made these tests slow: production scrypt costs ~0.3 s and every signed-up user
 * pays it, in parallel files that all share the CPU. Tests hash cheaply in the same format, so
 * `verifyPassword` (real, reads the cost from the hash) still checks them. The one test that asserts
 * the production cost imports the original with `vi.importActual`.
 */
vi.mock('../services/password.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/password.service')>()),
  hashPassword: async (password: string) => {
    const salt = randomBytes(16);
    const key = scryptSync(password.normalize('NFKC'), salt, 32, { N: 1024, r: 8, p: 1 });
    return ['scrypt', 1024, 8, 1, salt.toString('base64'), key.toString('base64')].join('$');
  },
}));
