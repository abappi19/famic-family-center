import { Elysia } from 'elysia';

import { authMiddleware } from '../../middlewares/auth.middleware';
import { listPolicies, setPolicy } from '../../services/sharing-policy.service';
import { policiesQuery, setPolicyBody } from '../../schemas/sharing.schema';

/** Your own settings, or with `sharerId` a child's, for their parents. */
export const policiesRoute = new Elysia({ prefix: '/policies' })
  .use(authMiddleware)
  .get('/', async ({ user, query }) => listPolicies(user.id, query.sharerId ?? user.id), {
    query: policiesQuery,
  })
  .put(
    '/',
    async ({ user, body: { sharerId, ...input } }) => {
      await setPolicy(user.id, sharerId ?? user.id, input);
      return { ok: true };
    },
    { body: setPolicyBody },
  );
