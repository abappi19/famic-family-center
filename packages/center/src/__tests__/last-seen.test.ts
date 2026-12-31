import { describe, expect, it } from 'vitest';

import { dropSocket, lastSeenFor, notePresence } from '../services/last-seen.service';
import { call, joinFamily, signUp } from './api.fixture';

describe('last seen', () => {
  it('says online, then when, to family who share, and nothing once switched off', async () => {
    const ana = await signUp('lsana');
    const bob = await signUp('lsbob');
    const stranger = await signUp('lsstr');
    const family = await call('POST', '/families', { token: ana.token, body: { name: 'F' } });
    await joinFamily(ana.token, family.body.family.id, bob);
    const anaSocket = {};
    const bobPhone = {};
    const bobWeb = {};
    const strangerSocket = {};
    const ask = () =>
      lastSeenFor({ socket: anaSocket, userId: ana.user.id }, [bob.user.id, stranger.user.id]);

    notePresence(strangerSocket, stranger.user.id, 'active');
    notePresence(bobPhone, bob.user.id, 'active');
    // Ana doesn't share yet, so she hears nothing.
    expect(await ask()).toEqual({});

    notePresence(anaSocket, ana.user.id, 'active');
    notePresence(bobWeb, bob.user.id, 'active');
    expect(await ask()).toEqual({ [bob.user.id]: 0 });

    dropSocket(bobWeb, 1000);
    expect(await ask()).toEqual({ [bob.user.id]: 0 });
    notePresence(bobPhone, bob.user.id, 'away');
    const seen = await ask();
    expect(seen[bob.user.id]).toBeGreaterThan(1000);

    notePresence(bobPhone, bob.user.id, 'hidden');
    expect(await ask()).toEqual({ [bob.user.id]: null });
  });
});
