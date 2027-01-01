import { joinUrl } from '@famic/shared';
import { describe, expect, it, vi } from 'vitest';

import {
  offerClaim,
  printOwnerInvite,
  printUnlinked,
  reserveOwnerInvite,
  unlinkedMembers,
} from '../owner-invite.util.ts';

const api = 'https://abc.supabase.co/functions/v1/center';

describe('owner invite', () => {
  it('returns null when the center answers 409', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 409 }));
    expect(await reserveOwnerInvite(api, 'token', 'Home')).toBeNull();
    vi.unstubAllGlobals();
  });

  it('prints the family link, with no invite, when the center has a family', async () => {
    const lines: string[] = [];
    await printOwnerInvite(null, api, (s) => lines.push(String(s)));
    const out = lines.join('\n');
    expect(out).toContain('already has a family');
    expect(out).toContain('same Google account');
    expect(lines).toContain(joinUrl(api));
    expect(out).not.toContain('&i=');
  });
});

describe('members who cannot sign in', () => {
  const asad = { id: 'u-asad', fullName: 'Asad', role: 'admin' };
  const rina = { id: 'u-rina', fullName: 'Rina', role: 'member' };

  it('lists them, and treats an older center (404) as none', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ members: [asad, rina] }));
    const members = await unlinkedMembers(api, 'token');
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 404 }));
    expect(await unlinkedMembers(api, 'token')).toEqual([]);
    vi.unstubAllGlobals();

    const lines: string[] = [];
    printUnlinked(members, (s) => lines.push(String(s)));
    expect(lines.join('\n')).toContain("can't sign in");
    expect(lines).toContain('  Asad (admin)');
    expect(lines).toContain('  Rina (member)');
  });

  it('prints a sign-in link and QR for the member picked', async () => {
    const link = `${joinUrl(api)}&i=CLAIMCODE1`;
    const sent: unknown[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return Response.json({ members: [asad], invite: { code: 'CLAIMCODE1', link } });
    });
    const lines: string[] = [];
    await offerClaim(api, 'token', [asad, rina], {
      ask: async () => 'u-asad',
      log: (s) => lines.push(String(s)),
      interactive: true,
    });
    vi.unstubAllGlobals();
    expect(sent).toEqual([{ setupToken: 'token', userId: 'u-asad' }]);
    expect(lines.join('\n')).toContain('Sign-in link for Asad');
    expect(lines).toContain(link);
  });

  it('asks nothing without a terminal, and makes nothing when skipped', async () => {
    const fetched = vi.fn();
    vi.stubGlobal('fetch', fetched);
    const lines: string[] = [];
    await offerClaim(api, 'token', [asad], {
      log: (s) => lines.push(String(s)),
      interactive: false,
    });
    expect(lines.join('\n')).toContain('Run this again in a terminal');
    await offerClaim(api, 'token', [asad], { ask: async () => '', interactive: true });
    vi.unstubAllGlobals();
    expect(fetched).not.toHaveBeenCalled();
  });
});
