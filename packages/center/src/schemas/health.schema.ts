import { t } from '../utils/schema.util';

/** `?deep=1` also asks the database. */
export const healthQuery = t.Object({ deep: t.Optional(t.String()) });
