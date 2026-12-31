import { Elysia } from 'elysia';

import { userIdRoute } from './[id]';

export const userRoutes = new Elysia({ prefix: '/users' }).use(userIdRoute);
