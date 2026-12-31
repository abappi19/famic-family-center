import { Elysia } from 'elysia';

import { googleSignInBody } from '../../schemas/auth.schema';
import { signInWithGoogle } from '../../services/sign-in.service';

export const googleRoute = new Elysia().post('/google', ({ body }) => signInWithGoogle(body), {
  body: googleSignInBody,
});
