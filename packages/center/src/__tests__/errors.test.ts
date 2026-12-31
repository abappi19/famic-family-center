import { DrizzleQueryError } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import { db } from '../db/client';
import { call, signUp } from './api.fixture';

describe('unexpected errors', () => {
  it('log the route, code and driver message, never the query params', async () => {
    const { token } = await signUp('err');
    const pgError = Object.assign(new Error('boom'), { code: 'XX000' });
    const select = vi.spyOn(db, 'select').mockImplementation(() => {
      throw new DrizzleQueryError('select 1', ['SECRET-HASH'], pgError);
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await call('GET', '/families', { token });
    expect(response.status).toBe(500);
    expect(log).toHaveBeenCalledWith('GET /families', 'XX000', 'boom');
    expect(JSON.stringify(log.mock.calls)).not.toContain('SECRET');
    select.mockRestore();
    log.mockRestore();
  });

  it('answer 400 to an id that is not a uuid, never 500', async () => {
    const { token } = await signUp('err');
    expect((await call('GET', '/families/abc', { token })).status).toBe(400);
    expect((await call('GET', '/families/abc/todos', { token })).status).toBe(400);
    // These check the id in code first and answer 404, which is fine too.
    expect((await call('GET', '/users/abc/bundles', { token })).status).not.toBe(500);
    expect((await call('DELETE', '/devices/abc', { token })).status).not.toBe(500);
  });

  it('answer 400 to an empty PATCH', async () => {
    const { token } = await signUp('err');
    const family = await call('POST', '/families', { token, body: { name: 'F' } });
    const id = family.body.family.id;
    expect((await call('PATCH', `/families/${id}`, { token, body: {} })).status).toBe(400);
    const todo = `/families/${id}/todos/${crypto.randomUUID()}`;
    expect((await call('PATCH', todo, { token, body: {} })).status).toBe(400);
  });
});
