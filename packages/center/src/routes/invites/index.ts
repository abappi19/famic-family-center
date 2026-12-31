import { Elysia } from 'elysia';

import { inviteCodeRoute } from './[code].route';

export const inviteRoutes = new Elysia({ prefix: '/invites' }).use(inviteCodeRoute);
