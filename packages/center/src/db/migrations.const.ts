import { fileURLToPath } from 'node:url';

/**
 * The core's generated migrations. Resolved from this file, so a bundle that inlines it looks
 * beside the bundle: the Dockerfile puts the folder where `dist/index.js` finds it.
 */
export const MIGRATIONS_FOLDER = fileURLToPath(
  new URL('../../drizzle/migrations', import.meta.url),
);
