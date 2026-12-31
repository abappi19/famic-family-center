import { t, uuid } from '../utils/schema.util';

export const userAvatarParams = t.Object({ id: uuid(), hash: t.String() });

export const bundlesQuery = t.Object({ deviceId: t.Optional(uuid()) });
