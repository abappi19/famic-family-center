import { Elysia } from 'elysia';

import { tokenRoute } from './token.route';

export const realtimeRoutes = new Elysia({ prefix: '/realtime' }).use(tokenRoute);
