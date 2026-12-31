import { describe, expect, it } from 'vitest';

import { admin, operatorToken } from './admin.fixture';

describe('admin gateway registration', () => {
  it('has no gateway route any more', async () => {
    const token = await operatorToken();
    expect((await admin('POST', '/gateway/register', { token })).status).toBe(404);
  });
});
