import { Elysia } from 'elysia';

import type { CenterEndpoints } from '../../../../../services/descriptor.service';
import { registerRoute } from './register.route';

export const gatewayRoutes = (endpoints: CenterEndpoints) =>
  new Elysia({ prefix: '/gateway' }).use(registerRoute(endpoints));
