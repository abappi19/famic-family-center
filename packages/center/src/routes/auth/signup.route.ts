import { Elysia } from 'elysia';

import { signupBody } from '../../schemas/auth.schema';
import { signUp } from '../../services/sign-in.service';

export const signupRoute = new Elysia().post('/signup', ({ body }) => signUp(body), {
  body: signupBody,
});
