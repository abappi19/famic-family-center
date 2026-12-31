import { describe, expect, it } from 'vitest';

import { admin, operatorToken } from './admin.fixture';

describe('admin gateway registration', () => {
  it('has no gateway route any more, and health reports no gateway state', async () => {
    const token = await operatorToken();
    expect((await admin('POST', '/gateway/register', { token })).status).toBe(404);
    expect((await admin('GET', '/health', { token })).body.pushGateway).toBeNull();
  });
});
