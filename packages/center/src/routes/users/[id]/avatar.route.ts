import { Elysia } from 'elysia';

import { authMiddleware } from '../../../middlewares/auth.middleware';
import { readAvatar } from '../../../services/avatar.service';
import { userAvatarParams } from '../../../schemas/user.schema';

/**
 * A family member's photo. The hash is in the path, so a new photo is a new URL and the old one can
 * be cached for good.
 */
export const avatarRoute = new Elysia({ prefix: '/avatar' }).use(authMiddleware).get(
  '/:hash',
  async ({ user, params }) => {
    const { id, hash } = params as { id: string; hash: string };
    return new Response(await readAvatar(user.id, id, hash), {
      headers: {
        'content-type': 'image/webp',
        'cache-control': 'private, max-age=31536000, immutable',
        etag: `"${hash}"`,
      },
    });
  },
  { params: userAvatarParams },
);
