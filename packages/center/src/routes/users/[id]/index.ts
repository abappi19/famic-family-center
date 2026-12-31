import { Elysia } from 'elysia';

import { avatarRoute } from './avatar.route';
import { bundlesRoute } from './bundles.route';

export const userIdRoute = new Elysia({ prefix: '/:id' }).use(avatarRoute).use(bundlesRoute);
