import { announceFamilyChange } from '@famic/center/services/family-events.service';

import { serve } from '../_shared/runtime';
import { routes } from './routes';

serve(routes, { after: announceFamilyChange });
