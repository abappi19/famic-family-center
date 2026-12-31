import { Elysia, status } from 'elysia';

import { authMiddleware } from '../../../middlewares/auth.middleware';
import { ageBandOf } from '../../../services/birthdate.service';
import { requireMember } from '../../../services/family-access.service';
import {
  acceptRelationship,
  listRelationships,
  removeRelationship,
  setRelationship,
} from '../../../services/relationship.service';
import {
  acceptRelationshipBody,
  relationshipPairBody,
  setRelationshipBody,
} from '../../../schemas/family.schema';

/**
 * An admin, or either of the two people, proposes a link and each person accepts their side
 * (PATCH), naming what the other is to them; a confirmed parent may accept for a child under 13,
 * and a confirmed parent's own proposal to their child under 13 counts as accepted. Either person, or an admin, can
 * remove it, except a child under 13.
 */
export const relationshipRoutes = new Elysia({ prefix: '/families/:id/relationships' })
  .use(authMiddleware)
  .get('/', async ({ user, params }) => {
    await requireMember(params.id, user.id);
    return { relationships: await listRelationships(params.id) };
  })
  .put(
    '/',
    async ({ user, params, body }) => {
      const me = await requireMember(params.id, user.id);
      if (me.role !== 'admin' && user.id !== body.userId && user.id !== body.otherId) {
        throw status(403, { error: 'Ask a family admin to set this' });
      }
      await setRelationship(params.id, user.id, body);
      return { ok: true };
    },
    { body: setRelationshipBody },
  )
  .patch(
    '/',
    async ({ user, params, body }) => {
      await requireMember(params.id, user.id);
      await acceptRelationship(
        params.id,
        user.id,
        body.userId ?? user.id,
        body.otherId,
        body.label,
      );
      return { ok: true };
    },
    { body: acceptRelationshipBody },
  )
  .delete(
    '/',
    async ({ user, params, body }) => {
      const me = await requireMember(params.id, user.id);
      const party = user.id === body.userId || user.id === body.otherId;
      if (me.role !== 'admin' && (!party || (await ageBandOf(user.id)) === 'under13')) {
        throw status(403, { error: 'Ask a family admin to remove this' });
      }
      await removeRelationship(params.id, body.userId, body.otherId);
      return { ok: true };
    },
    { body: relationshipPairBody },
  );
