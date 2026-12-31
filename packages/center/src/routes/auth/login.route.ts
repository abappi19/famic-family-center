import { Elysia } from 'elysia';

import { loginBody } from '../../schemas/auth.schema';

import { logIn } from '../../services/sign-in.service';

export const loginRoute = new Elysia().post(
  '/login',
  ({ body }) => logIn(body.username, body.password),
  { body: loginBody },
);
