import { SHARING_ACCESS, SHARING_CATEGORIES } from '../db/schema';
import { t, uuid } from '../utils/schema.util';

const optionalSharer = t.Optional(uuid());

export const sharerQuery = t.Object({ sharerId: uuid() });

export const policiesQuery = t.Object({ sharerId: optionalSharer });

export const setPolicyBody = t.Object({
  sharerId: optionalSharer,
  viewerId: uuid(),
  category: t.Union(SHARING_CATEGORIES.map((category) => t.Literal(category))),
  access: t.Union(SHARING_ACCESS.map((access) => t.Literal(access))),
});

export const birthdateBody = t.Object({
  userId: t.Optional(uuid()),
  birthdate: t.String({ format: 'date' }),
});
