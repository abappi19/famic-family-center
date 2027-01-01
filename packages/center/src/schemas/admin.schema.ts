import { MAX_RETENTION_DAYS, MIN_RETENTION_DAYS } from '../consts/retention.const';
import { t } from '../utils/schema.util';
import { nameField } from './name.schema';

const MB = 1024 * 1024;

export const setupBody = t.Object({ setupToken: t.String({ maxLength: 256 }) });

export const adminSessionBody = t.Object({ operatorPassword: t.String({ maxLength: 256 }) });

export const claimBody = t.Object({
  setupToken: t.String({ maxLength: 256 }),
  operatorPassword: t.String({ minLength: 12, maxLength: 256 }),
});

/** `setupToken`: the deploy CLI's call, before the center has a family (no operator token then). */
export const centerFamilyBody = t.Object({
  name: nameField(),
  setupToken: t.Optional(t.String({ maxLength: 256 })),
});

/** Any subset of the settings. `slug` is left out on purpose: slugs are dropped, and it is dropped from a PATCH body. */
export const settingsPatchBody = t.Partial(
  t.Object({
    name: nameField(),
    // A 64 KB image as a data URL.
    icon: t.Union([t.String({ maxLength: 90_000 }), t.Null()]),
    accent: t.String({ pattern: '^#[0-9a-fA-F]{6}$' }),
    description: t.String({ maxLength: 500 }),
    signup: t.Union([t.Literal('open'), t.Literal('invite')]),
    createFamily: t.Union([t.Literal('anyone'), t.Literal('operator')]),
    families: t.Union([t.Literal('single'), t.Literal('multi')]),
    maxMembers: t.Integer({ minimum: 1, maximum: 500 }),
    attachments: t.Boolean(),
    maxUploadBytes: t.Integer({ minimum: 1, maximum: 50 * MB }),
    retentionDays: t.Integer({ minimum: MIN_RETENTION_DAYS, maximum: MAX_RETENTION_DAYS }),
    allowedOrigins: t.Array(t.String({ pattern: '^https?://[^/\\s]+$', maxLength: 256 }), {
      maxItems: 20,
    }),
    gifs: t.Boolean(),
    linkPreviews: t.Boolean(),
  }),
);

/** `POST /claims`: the deploy CLI lists members with no Google account, or makes a claim code for one. */
export const memberClaimBody = t.Object({
  setupToken: t.String({ maxLength: 256 }),
  userId: t.Optional(t.String({ maxLength: 64 })),
});
