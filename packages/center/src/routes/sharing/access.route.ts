import { Elysia } from 'elysia';

import { SHARING_CATEGORIES } from '../../db/schema';
import { authMiddleware } from '../../middlewares/auth.middleware';
import { accessFor } from '../../services/sharing-policy.service';
import { sharerQuery } from '../../schemas/sharing.schema';

/** How `sharerId` answers my request for each category, so the asker knows what to expect. */
export const accessRoute = new Elysia({ prefix: '/access' }).use(authMiddleware).get(
  '/',
  async ({ user, query }) => ({
    access: Object.fromEntries(
      await Promise.all(
        SHARING_CATEGORIES.map(
          async (category) =>
            [category, await accessFor(user.id, query.sharerId, category)] as const,
        ),
      ),
    ),
  }),
  { query: sharerQuery },
);
