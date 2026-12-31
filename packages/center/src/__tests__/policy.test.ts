import { describe, expect, it } from 'vitest';

import { call, signUp } from './api.fixture';
import { googleToken, useFakeGoogle } from './google.fixture';

useFakeGoogle();

let counter = 0;
const google = (extra: Record<string, unknown>) => {
  counter += 1;
  return call('POST', '/auth/google', {
    body: {
      idToken: googleToken({ sub: `pol-${counter}`, email: `pol${counter}@example.com` }),
      ...extra,
    },
  });
};

describe('accepting the policy', () => {
  it('records the version for an adult at Google sign-in and again on request', async () => {
    const { body } = await google({ adult: true, policyVersion: 'v1' });
    expect(body.user.policyVersion).toBe('v1');
    const next = await call('POST', '/me/policy', { token: body.token, body: { version: 'v2' } });
    expect(next.body.user.policyVersion).toBe('v2');
    expect(next.body.user.policyAcceptedBy).toBeNull();
  });

  it('leaves an old app with no record, and lets it accept later', async () => {
    const me = await signUp('polold');
    expect(me.user.policyVersion).toBeNull();
    expect(
      (await call('POST', '/me/policy', { token: me.token, body: { version: 'v1' } })).status,
    ).toBe(200);
  });

  it('keeps someone who said they are under 18 from accepting alone', async () => {
    const { body } = await google({ adult: false });
    expect(body.user.declaredMinor).toBe(true);
    const own = await call('POST', '/me/policy', { token: body.token, body: { version: 'v1' } });
    expect(own.status).toBe(403);
  });
});
