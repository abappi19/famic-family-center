import { joinUrl } from '@famic/shared';
import { describe, expect, it, vi } from 'vitest';

import { printOwnerInvite, reserveOwnerInvite } from '../owner-invite.util.ts';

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
