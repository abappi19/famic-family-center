import { describe, expect, it } from 'vitest';

import type { CenterAdminApi } from '../admin-client.util';
import { connectCenter } from '../connect-center.util';
import { HttpError } from '../http.util';
import { mockCenterAdmin } from '../mock-center.util';

const api = (patch: Partial<CenterAdminApi>): CenterAdminApi => ({ ...mockCenterAdmin, ...patch });

describe('connectCenter', () => {
  it('returns the descriptor and meta of a famic center', async () => {
    const c = await connectCenter(mockCenterAdmin, 'https://x.supabase.co/functions/v1');
    expect(c.meta.centerId).toBe('c_mock');
  });
  it('refuses an address that does not answer as a center', async () => {
    const notCenter = api({ descriptor: () => Promise.reject(new HttpError(404, 'x')) });
    await expect(connectCenter(notCenter, 'https://x')).rejects.toThrow(
      'does not look like a famic center',
    );
    const down = api({ descriptor: () => Promise.reject(new TypeError('Failed to fetch')) });
    await expect(connectCenter(down, 'https://x')).rejects.toThrow('Could not reach that address');
  });
  it('explains a center without the admin API', async () => {
    const old = api({ meta: () => Promise.reject(new HttpError(501, 'x')) });
    await expect(connectCenter(old, 'https://x')).rejects.toThrow('does not answer the admin API');
  });
});
