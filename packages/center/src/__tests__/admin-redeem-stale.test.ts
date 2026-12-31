import { describe, expect, it } from 'vitest';

import { db } from '../db/client';
import { families } from '../db/schema';
import { admin, operatorToken } from './admin.fixture';
import { call, signUp } from './api.fixture';
import { makeFamily } from './family.fixture';

describe('a reserved code after the family exists', () => {
  it('joins that family instead of creating a second one', async () => {
    const token = await operatorToken();
    const reserved = await admin('POST', '/families', { token, body: { name: 'Reserved' } });

    // A family made another way while the code waited (members can't POST one meanwhile).
    const { familyId } = await makeFamily(1);

    const joiner = await signUp('joiner');
    const reply = await call('POST', `/invites/${reserved.body.invite.code}`, {
      token: joiner.token,
    });
    expect(reply.body).toEqual({ familyId, status: 'pending' });
    expect(await db.select().from(families)).toHaveLength(1);
  });
});
