import { Elysia } from 'elysia';

import { authMiddleware } from '../../../middlewares/auth.middleware';
import { familyDevices } from '../../../services/family-directory.service';

export const devicesRoute = new Elysia({ prefix: '/devices' })
  .use(authMiddleware)
  .get('/', async ({ user, params }) => ({
    devices: await familyDevices((params as { id: string }).id, user.id),
  }));
