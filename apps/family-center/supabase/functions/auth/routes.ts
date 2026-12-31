import { googleSignInBody } from '@famic/center/schemas/auth.schema';
import { GOOGLE_ONLY, signInWithGoogle, signOut } from '@famic/center/services/sign-in.service';
import { HttpError } from '@famic/center/utils/http-error.util';

import { route } from '../_shared/handler';

export const routes = [
  // Username and password sign-in is gone: a member joins with Google.
  ...['/auth/signup', '/auth/login'].map((path) =>
    route({
      method: 'POST',
      path,
      handle: () => {
        throw new HttpError(403, GOOGLE_ONLY);
      },
    }),
  ),
  route({
    method: 'POST',
    path: '/auth/google',
    body: googleSignInBody,
    handle: ({ body }) => signInWithGoogle(body),
  }),
  route({
    method: 'POST',
    path: '/auth/logout',
    auth: true,
    handle: async ({ auth }) => {
      await signOut(auth.sessionId, auth.deviceId);
      return { ok: true };
    },
  }),
];
