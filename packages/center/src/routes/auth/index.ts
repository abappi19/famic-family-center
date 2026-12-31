import { Elysia } from 'elysia';

import { googleRoute } from './google.route';
import { loginRoute } from './login.route';
import { logoutRoute } from './logout.route';
import { signupRoute } from './signup.route';

export const authRoutes = new Elysia({ prefix: '/auth' })
  .use(signupRoute)
  .use(loginRoute)
  .use(logoutRoute)
  .use(googleRoute);
