// The older function for this path, kept for apps that saved `<url>/functions/v1`. New apps call
// `api`, which serves these routes too.
import { endpoints, serve } from '../_shared/runtime';
import { withAdminCors } from './cors';
import { adminRoutes } from './routes';

serve(adminRoutes(endpoints), { wrap: withAdminCors });
