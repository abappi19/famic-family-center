import { googleSignInBody, loginBody, signupBody } from '@famic/center/schemas/auth.schema';
import { logIn, signInWithGoogle, signOut, signUp } from '@famic/center/services/sign-in.service';

import { route } from '../_shared/handler';

export const routes = [
  route({
    method: 'POST',
    path: '/auth/signup',
    body: signupBody,
    handle: ({ body }) => signUp(body),
  }),
  route({
    method: 'POST',
    path: '/auth/login',
    body: loginBody,
    handle: ({ body }) => logIn(body.username, body.password),
  }),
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
