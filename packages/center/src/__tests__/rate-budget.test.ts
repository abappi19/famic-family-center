import { describe, expect, it } from 'vitest';

import { BUDGETS } from '../services/rate-budget.const';
import { app } from './app.fixture';
import { registerDevice, signUp } from './api.fixture';

/** Sends `count` requests to one endpoint and returns the last response. */
async function hammer(
  count: number,
  method: string,
  path: string,
  init: { token?: string; ip?: string; body?: unknown },
) {
  let last!: Response;
  for (let i = 0; i < count; i++) {
    last = await app.handle(
      new Request(`http://famic.test${path}`, {
        method,
        headers: {
          'content-type': 'application/json',
          'cf-connecting-ip': init.ip ?? '10.9.9.9',
          ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      }),
    );
  }
  return last;
}

function expectWall(response: Response) {
  expect(response.status).toBe(429);
  expect(Number(response.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);
}

describe('rate budgets', () => {
  it('auth: sign-up is 5 a minute per address, and the 429 carries retry-after', async () => {
    const { limit } = BUDGETS.signup;
    const body = { username: 'walled', fullName: 'W', password: 'correct horse' };
    const ok = await hammer(limit, 'POST', '/auth/signup', { ip: '10.7.0.1', body });
    expect(ok.status).not.toBe(429);
    const response = await hammer(1, 'POST', '/auth/signup', { ip: '10.7.0.1', body });
    expectWall(response);
    expect(await response.json()).toMatchObject({ retryAfter: expect.any(Number) });
  });

  it('link polling: creating a link request is 10 a minute per address', async () => {
    const body = { publicKey: 'k'.repeat(44), name: 'Browser' };
    await hammer(BUDGETS['link-create'].limit, 'POST', '/link-requests', { ip: '10.7.0.2', body });
    expectWall(await hammer(1, 'POST', '/link-requests', { ip: '10.7.0.2', body }));
  });

  it('admin: the session endpoint is 10 a minute per address', async () => {
    const body = { operatorPassword: 'wrong' };
    await hammer(BUDGETS['admin-session-ip'].limit, 'POST', '/admin/api/v1/session', {
      ip: '10.7.0.3',
      body,
    });
    expectWall(await hammer(1, 'POST', '/admin/api/v1/session', { ip: '10.7.0.3', body }));
  });

  it('presence: 30 a minute per device, counted per device', async () => {
    const { token } = await signUp('presence');
    await registerDevice(token);
    const body = { state: 'away' };
    const ok = await hammer(BUDGETS.presence.limit, 'POST', '/v1/presence', {
      token,
      ip: '10.7.0.4',
      body,
    });
    expect(ok.status).toBe(200);
    expectWall(await hammer(1, 'POST', '/v1/presence', { token, ip: '10.7.0.4', body }));
  });

  it('presence: last seen is 20 a minute per user', async () => {
    const { token } = await signUp('lastseen');
    const id = '00000000-0000-4000-8000-000000000000';
    await hammer(BUDGETS['last-seen'].limit, 'GET', `/v1/last-seen?userIds=${id}`, {
      token,
      ip: '10.7.0.5',
    });
    expectWall(await hammer(1, 'GET', `/v1/last-seen?userIds=${id}`, { token, ip: '10.7.0.5' }));
  });

  it('sends: attachment acks are 120 a minute per device', async () => {
    const { token } = await signUp('acks');
    await registerDevice(token);
    const path = '/attachments/00000000-0000-4000-8000-000000000000/ack';
    const ok = await hammer(BUDGETS['attach-ack'].limit, 'POST', path, { token, ip: '10.7.0.6' });
    expect(ok.status).not.toBe(429);
    expectWall(await hammer(1, 'POST', path, { token, ip: '10.7.0.6' }));
  });

  it('everything: one user is 600 a minute across endpoints, whatever the address', async () => {
    const { token } = await signUp('everything');
    const ok = await hammer(BUDGETS['user-all'].limit, 'GET', '/me', { token, ip: '10.7.0.7' });
    expect(ok.status).toBe(200);
    expectWall(await hammer(1, 'GET', '/me', { token, ip: '10.7.0.8' }));
  });
});
