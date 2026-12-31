import { createHash, timingSafeEqual } from 'node:crypto';

import { env } from '@famic/center/config/env.service';
import { runRetention } from '@famic/center/services/retention.service';
import { status } from '@famic/center/utils/http-error.util';

import { route } from '../_shared/handler';
import { serve } from '../_shared/runtime';

const digest = (text: string) => createHash('sha256').update(text).digest();

/**
 * The retention pass for a scheduler (`pg_cron`), with `authorization: Bearer <FAMIC_CRON_SECRET>`.
 * Without the secret set, or with a wrong one, it looks like a missing endpoint.
 */
serve([
  route({
    method: 'POST',
    path: '/internal/retention',
    handle: ({ request }) => {
      const secret = env.cronSecret;
      const given = request.headers.get('authorization')?.replace(/^Bearer /i, '') ?? '';
      if (!secret || !timingSafeEqual(digest(given), digest(secret)))
        throw status(404, { error: 'No such endpoint' });
      return runRetention();
    },
  }),
]);
