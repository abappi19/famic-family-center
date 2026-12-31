import { loginBody, signupBody } from '@famic/center/schemas/auth.schema';
import { checkBudget } from '@famic/center/services/rate-limit.service';
import { logIn, signOut, signUp } from '@famic/center/services/sign-in.service';

import { route } from '../_shared/handler';
import { serve } from '../_shared/runtime';

serve([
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
    handle: async ({ body }) => {
      await checkBudget('login-user', body.username.toLowerCase());
      return logIn(body.username, body.password);
    },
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
]);
