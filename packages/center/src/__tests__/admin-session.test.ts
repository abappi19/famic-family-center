import { describe, expect, it, vi } from 'vitest';

import { db } from '../db/client';
import { operatorSessions } from '../db/schema';
import { setCenterSetup } from '../services/center-setup.service';
import { admin, OPERATOR_PASSWORD, SETUP_TOKEN } from './admin.fixture';

describe('admin claim and sessions', () => {
  it('is unclaimed, refuses a wrong setup token, then claims once', async () => {
    expect((await admin('GET', '/meta')).body).toMatchObject({
      claimed: false,
      protocol: { min: 1, max: 1 },
    });
    const hook = vi.fn(async () => {});
    setCenterSetup({ hook });
    expect((await admin('POST', '/setup', { body: { setupToken: 'nope' } })).status).toBe(401);
    expect(hook).not.toHaveBeenCalled();
    expect((await admin('POST', '/setup', { body: { setupToken: SETUP_TOKEN } })).body).toEqual({
      ok: true,
    });
    expect(hook).toHaveBeenCalledOnce();
    setCenterSetup({});

    const claim = await admin('POST', '/claim', {
      body: { setupToken: SETUP_TOKEN, operatorPassword: OPERATOR_PASSWORD },
    });
    expect(claim.status).toBe(200);
    expect(claim.body.operatorToken).toEqual(expect.any(String));
    expect(claim.body.expiresAt).toBeGreaterThan(Date.now() + 11 * 3600_000);
    // Claimed means the family has an owner; the operator password alone doesn't make one.
    expect((await admin('GET', '/meta')).body.claimed).toBe(false);

    // The token is spent.
    const again = await admin('POST', '/claim', {
      body: { setupToken: SETUP_TOKEN, operatorPassword: 'another password' },
    });
    expect(again.status).toBe(409);
    expect((await admin('GET', '/settings', { token: claim.body.operatorToken })).status).toBe(200);
  });

  it('signs in with the operator password and refuses a wrong one', async () => {
    const wrong = await admin('POST', '/session', { body: { operatorPassword: 'wrong one' } });
    expect(wrong.status).toBe(401);
    const right = await admin('POST', '/session', {
      body: { operatorPassword: OPERATOR_PASSWORD },
    });
    expect(right.status).toBe(200);
    expect((await admin('GET', '/usage', { token: right.body.operatorToken })).status).toBe(200);
    const audit = await admin('GET', '/audit', { token: right.body.operatorToken });
    expect(audit.body.entries.map((e: { action: string }) => e.action)).toEqual(
      expect.arrayContaining(['claim', 'session', 'session.failed', 'setup']),
    );
  });

  it('locks an address out after 5 wrong passwords, even for the right one', async () => {
    const ip = '10.200.0.1';
    const statuses: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      statuses.push(
        (await admin('POST', '/session', { ip, body: { operatorPassword: 'x' } })).status,
      );
    }
    expect(statuses.every((s) => s === 401)).toBe(true);
    const locked = await admin('POST', '/session', {
      ip,
      body: { operatorPassword: OPERATOR_PASSWORD },
    });
    expect(locked.status).toBe(429);
  });

  it('refuses a missing, unknown or expired token, and writes without X-Famic-Admin', async () => {
    expect((await admin('GET', '/settings')).status).toBe(401);
    expect((await admin('GET', '/settings', { token: 'made-up' })).status).toBe(401);

    const { body } = await admin('POST', '/session', {
      body: { operatorPassword: OPERATOR_PASSWORD },
    });
    expect(
      (
        await admin('PATCH', '/settings', {
          token: body.operatorToken,
          body: {},
          headers: { 'x-famic-admin': '' },
        })
      ).status,
    ).toBe(403);

    await db.update(operatorSessions).set({ expiresAt: new Date(Date.now() - 1000) });
    expect((await admin('GET', '/settings', { token: body.operatorToken })).status).toBe(401);
  });
});
