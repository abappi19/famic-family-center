import { sql } from 'drizzle-orm';

import { env } from '../config/env.service';
import { db } from '../db/client';
import { status } from '../utils/http-error.util';

/** The healthcheck answer; `deep` also asks the database, and a dead one gives 503. */
export async function health(deep: boolean) {
  if (!deep) return { ok: true, sha: env.gitSha };
  const database = await db.execute(sql`select 1`).then(
    () => true,
    () => false,
  );
  if (!database) throw status(503, { ok: false, sha: env.gitSha, database });
  return { ok: true, sha: env.gitSha, database };
}
