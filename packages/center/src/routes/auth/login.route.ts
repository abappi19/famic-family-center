import { Elysia } from 'elysia';

import { loginBody } from '../../schemas/auth.schema';

import { checkBudget } from '../../services/rate-limit.service';
import { logIn } from '../../services/sign-in.service';

export const loginRoute = new Elysia().post(
  '/login',
  async ({ body }) => {
    await checkBudget('login-user', body.username.toLowerCase());
    return logIn(body.username, body.password);
  },
  { body: loginBody },
);
