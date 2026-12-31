import { t } from '../utils/schema.util';

export const gifQuery = t.Object({
  q: t.Optional(t.String({ maxLength: 100 })),
  provider: t.Optional(t.Union([t.Literal('giphy'), t.Literal('tenor')])),
  pos: t.Optional(t.String({ maxLength: 100 })),
});
