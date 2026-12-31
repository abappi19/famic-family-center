import { Elysia } from 'elysia';

import { authMiddleware } from '../../../middlewares/auth.middleware';
import { familyDetail } from '../../../services/family-directory.service';
import { deleteFamily, updateFamily } from '../../../services/family.service';
import { devicesRoute } from './devices.route';
import { invitesRoute } from './invites.route';
import { membersRoute } from './members';
import { ownerRoute } from './owner.route';
import { syncRoute } from './sync.route';
import { updateFamilyBody } from '../../../schemas/family.schema';

export const familyIdRoute = new Elysia({ prefix: '/:id' })
  .use(authMiddleware)
  .get('/', ({ user, params }) => familyDetail(params.id, user.id))
  .patch(
    '/',
    async ({ user, params, body }) => ({ family: await updateFamily(params.id, user.id, body) }),
    { body: updateFamilyBody },
  )
  .delete('/', async ({ user, params }) => {
    await deleteFamily(params.id, user.id);
    return { ok: true };
  })
  .use(membersRoute)
  .use(invitesRoute)
  .use(ownerRoute)
  .use(devicesRoute)
  .use(syncRoute);
