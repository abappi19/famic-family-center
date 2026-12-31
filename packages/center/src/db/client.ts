import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

import { env } from '../config/env.service';
import * as schema from './schema';

const url = env.databaseUrl;

if (!url) {
  // Loud and at boot. A server that starts without a database only fails on the first request, by
  // which time the cause is a stack trace inside a route.
  throw new Error('DATABASE_URL is missing. Set it in the environment.');
}

// `prepare: false` keeps a transaction pooler in front of Postgres working; the Compose database
// does not need it and does not mind it.
export const sql = postgres(url, {
  ssl: env.databaseSsl ? 'require' : false,
  prepare: false,
  // postgres.js treats a present-but-undefined `max` as zero connections, so only pass a real one.
  ...(env.databasePool && { max: env.databasePool }),
});

export const db = drizzle(sql, { schema });

export type Db = typeof db;
