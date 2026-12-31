import { CONTROL_API_PREFIX, type RegisterCenterRequest } from '@famic/shared';
import { sql } from 'drizzle-orm';

import { env } from '../../config/env.service';
import { db } from '../../db/client';
import { centerOperator } from '../../db/schema';
import { centerDescriptor, type CenterEndpoints } from '../descriptor.service';
import { status } from '../../utils/http-error.util';

/**
 * Registers this center with famic-api's registry (push gateway). famic-api re-fetches the
 * descriptor from `endpoints.api` with a nonce, so the signed claim is only a pointer to it.
 */
export async function registerWithControl(endpoints: CenterEndpoints) {
  const claim = await centerDescriptor(endpoints);
  if (!claim) throw status(409, { error: 'This center has no key yet (FAMIC_CENTER_KEY)' });
  const body: RegisterCenterRequest = { apiUrl: endpoints.api, claim };
  const response = await fetch(`${env.gatewayUrl}${CONTROL_API_PREFIX}/centers`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!response) throw status(502, { error: 'famic did not answer' });
  if (!response.ok) {
    const reply = (await response.json().catch(() => null)) as { error?: string } | null;
    // famic-api's own 4xx (reserved, suspended) is the operator's to read.
    throw status(response.status < 500 ? response.status : 502, {
      error: reply?.error ?? 'famic refused the registration',
    });
  }
  await db.update(centerOperator).set({ registeredAt: sql`now()` });
}
