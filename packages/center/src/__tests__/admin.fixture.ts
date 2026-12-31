import { ADMIN_API_PREFIX } from '@famic/shared';

import { app } from './app.fixture';

export const SETUP_TOKEN = 'test-setup-token-0123456789';
export const OPERATOR_PASSWORD = 'operator password 1';
process.env.FAMIC_SETUP_TOKEN = SETUP_TOKEN;

let ipCounter = 0;

/** Calls `/admin/api/v1<path>` the way the panel does: `X-Famic-Admin` on writes, its own address. */
export async function admin(
  method: string,
  path: string,
  options: { token?: string; body?: unknown; ip?: string; headers?: Record<string, string> } = {},
) {
  ipCounter += 1;
  const response = await app.handle(
    new Request(`http://famic.test${ADMIN_API_PREFIX}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        'cf-connecting-ip': options.ip ?? `10.9.${ipCounter >> 8}.${ipCounter & 255}`,
        ...(method === 'GET' ? {} : { 'x-famic-admin': '1' }),
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
        ...options.headers,
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
  );
  return { status: response.status, body: (await response.json()) as Record<string, any> };
}

/** Claims the center (once per test file) and returns an operator token. */
let claimed: Promise<string> | null = null;
export const operatorToken = () =>
  (claimed ??= admin('POST', '/claim', {
    body: { setupToken: SETUP_TOKEN, operatorPassword: OPERATOR_PASSWORD },
  }).then(({ body }) => body.operatorToken as string));
