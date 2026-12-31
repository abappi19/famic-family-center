import { describe, expect, it } from 'vitest';

import { call, signUp } from './api.fixture';

describe('auth regressions', () => {
  it('ignores ?token= on ordinary routes', async () => {
    const { token } = await signUp('query');
    expect((await call('GET', `/me?token=${token}`)).status).toBe(401);
  });

  it('answers 400 to an empty profile update', async () => {
    const { token } = await signUp('empty');
    expect((await call('PATCH', '/me', { token, body: {} })).status).toBe(400);
  });
});
