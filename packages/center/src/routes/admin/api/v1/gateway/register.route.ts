import { Elysia } from 'elysia';

import type { CenterEndpoints } from '../../../../../services/descriptor.service';
import { audit } from '../../../../../services/admin/audit.service';
import { registerWithControl } from '../../../../../services/admin/registry.service';
import { updateSettings } from '../../../../../services/center-settings.service';

export const registerRoute = (endpoints: CenterEndpoints) =>
  new Elysia().post('/register', async () => {
    await registerWithControl(endpoints);
    await updateSettings({ pushGateway: true });
    await audit('gateway.register');
    return { registered: true };
  });
