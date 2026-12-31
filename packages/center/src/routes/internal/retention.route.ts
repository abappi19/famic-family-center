import { createHash, timingSafeEqual } from 'node:crypto';

import { Elysia, status } from 'elysia';

import { env } from '../../config/env.service';
import { runRetention } from '../../services/retention.service';

const digest = (text: string) => createHash('sha256').update(text).digest();

/**
 * The retention pass for a scheduler (`pg_cron` on Supabase), with `authorization: Bearer
 * <FAMIC_CRON_SECRET>`. Without the secret set, or with a wrong one, it looks like a missing
 * endpoint.
 */
export const retentionRoute = new Elysia().post('/internal/retention', async ({ headers }) => {
  const secret = env.cronSecret;
  const given = headers.authorization?.replace(/^Bearer /i, '') ?? '';
  if (!secret || !timingSafeEqual(digest(given), digest(secret)))
    throw status(404, { error: 'No such endpoint' });
  return runRetention();
});
