import { Elysia } from 'elysia';

import { authMiddleware } from '../../middlewares/auth.middleware';
import { familiesOf } from '../../services/family-directory.service';
import { assertMayCreateFamily, createFamily } from '../../services/family.service';
import { familyIdRoute } from './[id]';
import { createFamilyBody } from '../../schemas/family.schema';

export const familyRoutes = new Elysia({ prefix: '/families' })
  .use(authMiddleware)
  .get('/', async ({ user }) => ({ families: await familiesOf(user.id) }))
  .post(
    '/',
    async ({ user, body }) => {
      await assertMayCreateFamily();
      return { family: { ...(await createFamily(user.id, body)), role: 'admin' } };
    },
    { body: createFamilyBody },
  )
  .use(familyIdRoute);
