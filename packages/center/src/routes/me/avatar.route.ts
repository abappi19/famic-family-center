import { Elysia, t } from 'elysia';

import { authMiddleware, toPublicUser } from '../../middlewares/auth.middleware';
import { removeAvatar, setAvatar } from '../../services/avatar.service';

/** Your profile photo: multipart with one `photo` file. The server re-encodes it before storing. */
export const avatarRoute = new Elysia({ prefix: '/avatar' })
  .use(authMiddleware)
  .put(
    '/',
    async ({ user, body }) => {
      const bytes = new Uint8Array(await body.photo.arrayBuffer());
      return { user: toPublicUser(await setAvatar(user.id, bytes)) };
    },
    { body: t.Object({ photo: t.File({ maxSize: '10m' }) }) },
  )
  .delete('/', async ({ user }) => ({ user: toPublicUser(await removeAvatar(user.id)) }));
