import { randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { admin, operatorToken } from './admin.fixture';

process.env.FAMIC_CENTER_KEY = randomBytes(32).toString('base64url');

afterEach(() => vi.restoreAllMocks());

const famicAnswers = (status: number, body: object) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status }));

describe('admin gateway registration', () => {
  it('has no slug route any more', async () => {
    const token = await operatorToken();
    const reply = await admin('POST', '/slug', { token, body: { slug: 'rahman' } });
    expect(reply.status).toBe(404);
  });

  it('registers with the push gateway and turns push on', async () => {
    const token = await operatorToken();
    const fetch = famicAnswers(200, { centerId: 'c_x', slug: null });
    expect((await admin('POST', '/gateway/register', { token })).body).toEqual({
      registered: true,
    });
    expect(JSON.parse(String(fetch.mock.calls[0]![1]?.body))).toEqual({
      apiUrl: 'https://famic.test',
      claim: expect.objectContaining({ famic: 1 }),
    });
    const health = await admin('GET', '/health', { token });
    expect(health.body.pushGateway).toBe(true);
  });
});
