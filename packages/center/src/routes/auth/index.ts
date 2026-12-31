import { Elysia } from 'elysia';

import { GOOGLE_ONLY } from '../../services/sign-in.service';
import { status } from '../../utils/http-error.util';
import { googleRoute } from './google.route';
import { logoutRoute } from './logout.route';

const refuse = () => {
  throw status(403, GOOGLE_ONLY);
};

export const authRoutes = new Elysia({ prefix: '/auth' })
  .post('/signup', refuse)
  .post('/login', refuse)
  .use(logoutRoute)
  .use(googleRoute);
