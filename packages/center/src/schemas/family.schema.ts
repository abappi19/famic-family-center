import { MAX_MB_CHOICES, MEDIA_KINDS } from '@famic/crypto';

import { t, uuid } from '../utils/schema.util';
import { nameField } from './name.schema';

const currency = t.Optional(t.String({ pattern: '^[A-Za-z]{3}$' }));
const pair = { userId: uuid(), otherId: uuid() };

export const createFamilyBody = t.Object({
  name: nameField(),
  currency,
});

export const updateFamilyBody = t.Object(
  {
    name: t.Optional(nameField()),
    currency,
    /** Replaces the whole set: what is turned off for everyone, and the file size limit. */
    mediaRules: t.Optional(
      t.Object(
        {
          off: t.Optional(
            t.Array(t.Union(MEDIA_KINDS.map((kind) => t.Literal(kind))), {
              uniqueItems: true,
            }),
          ),
          maxMb: t.Optional(t.Union(MAX_MB_CHOICES.map((mb) => t.Literal(mb)))),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { minProperties: 1 },
);

export const updateMemberBody = t.Object(
  {
    role: t.Optional(t.Union([t.Literal('admin'), t.Literal('member'), t.Literal('child')])),
    /** Approves a pending member. */
    status: t.Optional(t.Literal('active')),
  },
  { minProperties: 1 },
);

export const transferOwnerBody = t.Object({ userId: uuid() });

export const setRelationshipBody = t.Object({
  ...pair,
  kind: t.Union([
    t.Literal('spouse'),
    t.Literal('parent'),
    t.Literal('child'),
    t.Literal('sibling'),
    t.Literal('other'),
  ]),
  label: t.Optional(t.String({ maxLength: 30 })),
});

export const acceptRelationshipBody = t.Object({
  userId: t.Optional(uuid()),
  otherId: uuid(),
  // What `otherId` is to the person accepting; an older app leaves it out.
  label: t.Optional(t.String({ maxLength: 30 })),
});

export const relationshipPairBody = t.Object(pair);

/** No body for a plain invite; `email` locks it to the Google account with that email. */
export const createInviteBody = t.Union([
  t.Object({ email: t.Optional(t.String({ format: 'email', maxLength: 254 })) }),
  t.Undefined(),
]);
