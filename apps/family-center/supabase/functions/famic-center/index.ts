// Its own function, because a join link names `<url>/functions/v1` and a device reads this path
// there before it knows the `api` address. `api` serves these routes too.
import { serve } from '../_shared/runtime';
import { routes } from './routes';

serve(routes);
