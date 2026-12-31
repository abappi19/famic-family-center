import { Elysia } from 'elysia';

import { accessRoute } from './access.route';
import { birthdateRoute } from './birthdate.route';
import { policiesRoute } from './policies.route';

export const sharingRoutes = new Elysia({ prefix: '/sharing' })
  .use(policiesRoute)
  .use(accessRoute)
  .use(birthdateRoute);
