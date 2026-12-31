import { NOT_RESERVED_NAME_PATTERN, RESERVED_NAME_MESSAGE } from '@famic/shared';

import { t } from '../utils/schema.util';

/** A family or center name: 1 to 80 characters, and never "Famic". */
export const nameField = () =>
  t.String({
    minLength: 1,
    maxLength: 80,
    pattern: NOT_RESERVED_NAME_PATTERN,
    error: RESERVED_NAME_MESSAGE,
  });
