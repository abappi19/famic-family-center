import { endpoints, serve } from '../_shared/runtime';
import { withAdminCors } from './cors';
import { adminRoutes } from './routes';

serve(adminRoutes(endpoints), { wrap: withAdminCors });
