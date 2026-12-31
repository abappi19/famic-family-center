// oxlint-disable-next-line import/no-unassigned-import -- swaps the database for PGlite
import '@famic/center/__tests__/setup-db';

import { expect, it } from 'vitest';

import { app } from '@famic/center/__tests__/app.fixture';
import { ADMIN_API_PREFIX } from '@famic/shared';

import { adminRoutes } from '../routes';

it("serves exactly the admin routes of the center's Elysia app", () => {
  const wanted = (app.routes as { method: string; path: string }[])
    .filter((r) => r.path.startsWith(ADMIN_API_PREFIX) && !['OPTIONS', 'ALL'].includes(r.method))
    .map((r) => `${r.method} ${r.path}`)
    .sort();
  const served = adminRoutes({ api: 'http://edge.test', realtime: {} } as never).map(
    (r) => `${r.method} ${r.path}`,
  );
  expect(served.sort()).toEqual(wanted);
  expect(served).not.toContain(`POST ${ADMIN_API_PREFIX}/slug`);
});
