// The older function for this path, kept for apps that saved `<url>/functions/v1`. New apps call
// `api`, which serves these routes too.
import { serve } from '../_shared/runtime';
import { routes } from './routes';

serve(routes);
