import { afterEach, describe, expect, it, vi } from 'vitest';

import { push, type PushNotice } from '../services/push.service';
import { call, signUp } from './api.fixture';

const flush = () => new Promise((r) => setTimeout(r, 50));

async function setUp() {
  const ana = await signUp('ana');
  const cat = await signUp('cat');
  const family = await call('POST', '/families', { token: ana.token, body: { name: 'Home' } });
  const id = family.body.family.id as string;
  return { ana, cat, id };
}

async function ask(id: string, ownerToken: string, joinerToken: string) {
  const invite = await call('POST', `/families/${id}/invites`, { token: ownerToken });
  await call('POST', `/invites/${invite.body.invite.code}`, { token: joinerToken });
}

const sent = (spy: { mock: { calls: [string[], PushNotice][] } }) =>
  spy.mock.calls.map(([to, notice]) => [to, notice.body]);

afterEach(() => vi.restoreAllMocks());

describe('member event pushes', () => {
  it('tells admins about a join request, and the family about an approval', async () => {
    const { ana, cat, id } = await setUp();
    const spy = vi.spyOn(push, 'notice').mockResolvedValue();
    await ask(id, ana.token, cat.token);
    await flush();
    expect(sent(spy)).toEqual([[[ana.user.id], `${cat.user.fullName} asked to join the family`]]);
    expect(spy.mock.calls[0]![1]).toMatchObject({ title: 'Home', familyId: id });

    const bob = await signUp('bob');
    await ask(id, ana.token, bob.token);
    await call('PATCH', `/families/${id}/members/${bob.user.id}`, {
      token: ana.token,
      body: { status: 'active' },
    });
    await flush();
    spy.mockClear();
    await call('PATCH', `/families/${id}/members/${cat.user.id}`, {
      token: ana.token,
      body: { status: 'active' },
    });
    await flush();
    expect(sent(spy)).toEqual([
      [[cat.user.id], `${ana.user.fullName} accepted your request to join`],
      [[bob.user.id], `${cat.user.fullName} joined the family`],
    ]);
  });

  it('tells a declined, removed or leaving member’s side what happened', async () => {
    const { ana, cat: first, id } = await setUp();
    let cat = first;
    const spy = vi.spyOn(push, 'notice').mockResolvedValue();
    await ask(id, ana.token, cat.token);
    await call('DELETE', `/families/${id}/members/${cat.user.id}`, { token: ana.token });
    await flush();
    expect(sent(spy).at(-1)).toEqual([[cat.user.id], 'Your request to join wasn’t accepted']);

    await ask(id, ana.token, cat.token);
    await call('PATCH', `/families/${id}/members/${cat.user.id}`, {
      token: ana.token,
      body: { status: 'active' },
    });
    await call('DELETE', `/families/${id}/members/${cat.user.id}`, { token: ana.token });
    await flush();
    expect(sent(spy).at(-1)).toEqual([
      [cat.user.id],
      `${ana.user.fullName} removed you from the family`,
    ]);
    // A removed member's session ends, so the same person signs in again to ask once more.
    cat = await signUp('cat');

    await ask(id, ana.token, cat.token);
    await call('PATCH', `/families/${id}/members/${cat.user.id}`, {
      token: ana.token,
      body: { status: 'active' },
    });
    await flush();
    spy.mockClear();
    await call('DELETE', `/families/${id}/members/${cat.user.id}`, { token: cat.token });
    await flush();
    expect(sent(spy)).toEqual([[[ana.user.id], `${cat.user.fullName} left the family`]]);
  });
});
