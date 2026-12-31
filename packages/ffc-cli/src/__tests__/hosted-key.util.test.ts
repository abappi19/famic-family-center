import { afterEach, describe, expect, it, vi } from 'vitest';

import { ensureRealtimePrivate } from '../hosted-key.util.ts';

const calls: string[] = [];
function stubRealtime(privateOnly: boolean | null, patchStatus = 200) {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    calls.push(`${init.method ?? 'GET'} ${url} ${init.body ?? ''}`.trim());
    if (init.method === 'PATCH') return new Response('{}', { status: patchStatus });
    return Response.json({ private_only: privateOnly });
  });
}
afterEach(() => {
  calls.length = 0;
  vi.unstubAllGlobals();
});

describe('ensureRealtimePrivate', () => {
  it('leaves a project that is already private alone', async () => {
    stubRealtime(true);
    expect(await ensureRealtimePrivate('ref', 't')).toBe('present');
    expect(calls).toHaveLength(1);
  });

  it('turns public access off when it is on', async () => {
    stubRealtime(false);
    expect(await ensureRealtimePrivate('ref', 't')).toBe('set');
    expect(calls[1]).toBe(
      'PATCH https://api.supabase.com/v1/projects/ref/config/realtime {"private_only":true}',
    );
  });

  it('throws when the API refuses, so the wizard can show the dashboard link', async () => {
    stubRealtime(false, 403);
    await expect(ensureRealtimePrivate('ref', 't')).rejects.toThrow(/403/);
  });
});
