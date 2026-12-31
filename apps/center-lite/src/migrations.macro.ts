import { MIGRATIONS_FOLDER } from '@famic/center/db/migrations.const';
import { readMigrationFiles } from 'drizzle-orm/migrator';

/**
 * A Bun macro: the core's Drizzle migrations, read when the code is bundled and inlined as data, so
 * the compiled binary carries them and needs no folder beside it.
 */
export const migrations = () => readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER });
