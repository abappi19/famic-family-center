import { fileURLToPath } from 'node:url';

import { readMigrationFiles } from 'drizzle-orm/migrator';
import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import { db } from '../db/client';
import { runCenterSetup, setCenterSetup } from '../services/center-setup.service';

const migrations = readMigrationFiles({
  migrationsFolder: fileURLToPath(new URL('../../drizzle/migrations', import.meta.url)),
});
const applied = async () =>
  (await db.execute(
    sql`select count(*)::int as n from drizzle.__drizzle_migrations`,
  )) as unknown as {
    rows: { n: number }[];
  };

describe('center setup', () => {
  it('applies embedded migrations once, then runs the runtime hook', async () => {
    const hook = vi.fn(async () => {});
    const before = (await applied()).rows[0]!.n;
    setCenterSetup({ migrations, hook });

    await runCenterSetup();
    await runCenterSetup();

    expect((await applied()).rows[0]!.n).toBe(before);
    expect(before).toBe(migrations.length);
    expect(hook).toHaveBeenCalledTimes(2);
  });

  it('applies a migration the database does not have yet', async () => {
    const last = migrations.at(-1)!;
    const next = {
      sql: ['create table setup_probe (id int)'],
      bps: true,
      folderMillis: last.folderMillis + 1,
      hash: 'probe',
    };
    setCenterSetup({ migrations: [...migrations, next] });
    await runCenterSetup();
    await expect(db.execute(sql`select * from setup_probe`)).resolves.toBeDefined();
  });
});
