import { describe, expect, it } from 'vitest';

import { db } from '../db/client';
import { families } from '../db/schema';
import { admin, operatorToken } from './admin.fixture';
import { call, signUp } from './api.fixture';

describe('a reserved code after the family exists', () => {
  it('joins that family instead of creating a second one', async () => {
    const token = await operatorToken();
    const reserved = await admin('POST', '/families', { token, body: { name: 'Reserved' } });

    const founder = await signUp('founder');
    const created = await call('POST', '/families', {
      token: founder.token,
      body: { name: 'Real' },
    });

    const joiner = await signUp('joiner');
    const reply = await call('POST', `/invites/${reserved.body.invite.code}`, {
      token: joiner.token,
    });
    expect(reply.body).toEqual({ familyId: created.body.family.id, status: 'pending' });
    expect(await db.select().from(families)).toHaveLength(1);
  });
});
