import { sql } from 'drizzle-orm';
import type { MigrationMeta } from 'drizzle-orm/migrator';

import { db } from '../db/client';

export type { MigrationMeta };

/** What a runtime brings to setup: its embedded migrations and anything its platform needs. */
export type CenterSetup = {
  /** Drizzle's migrations as data (`readMigrationFiles`), for runtimes that can't read the folder. */
  migrations?: MigrationMeta[];
  /** Runs after the migrations, e.g. creating the storage bucket. */
  hook?: () => Promise<void>;
};

let current: CenterSetup = {};

/** Called once by `createApp` with the runtime's setup. */
export function setCenterSetup(setup: CenterSetup) {
  current = setup;
}

/**
 * Drizzle's own migration loop (`PgDialect.migrate`), on data instead of a folder and inside one
 * transaction that first takes an advisory lock, so two setups can't run it at once. Same table and
 * rows as Drizzle's migrator, so the Bun server's boot and this agree on what is applied.
 */
async function migrate(migrations: MigrationMeta[]) {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('famic-center-setup'))`);
    await tx.execute(sql`create schema if not exists drizzle`);
    await tx.execute(
      sql`create table if not exists drizzle.__drizzle_migrations (id serial primary key, hash text not null, created_at bigint)`,
    );
    const last = await tx.execute(
      sql`select created_at from drizzle.__drizzle_migrations order by created_at desc limit 1`,
    );
    const rows = ((last as { rows?: unknown[] }).rows ?? last) as { created_at: string }[];
    const lastMillis = Number(rows[0]?.created_at ?? 0);
    for (const migration of migrations) {
      if (migration.folderMillis <= lastMillis) continue;
      for (const statement of migration.sql) await tx.execute(sql.raw(statement));
      await tx.execute(
        sql`insert into drizzle.__drizzle_migrations (hash, created_at) values (${migration.hash}, ${migration.folderMillis})`,
      );
    }
  });
}

/**
 * The center's setup (`POST /admin/api/v1/setup`): the runtime's embedded migrations, then its
 * hook. Safe to repeat: applied migrations are skipped.
 */
export async function runCenterSetup() {
  const { migrations, hook } = current;
  if (migrations?.length) await migrate(migrations);
  await hook?.();
}
