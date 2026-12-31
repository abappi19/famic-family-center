import { nullable, t, uuid } from '../utils/schema.util';

/** The avatar's photo is a multipart file, checked by its route, so it has no schema here. */
export const updateProfileBody = t.Object(
  {
    fullName: t.Optional(t.String({ minLength: 1, maxLength: 124 })),
    avatar: t.Optional(t.Integer({ minimum: 0, maximum: 1000 })),
    availability: t.Optional(nullable(t.Union([t.Literal('busy'), t.Literal('away')]))),
  },
  { minProperties: 1 },
);

/**
 * The password again, or for a Google member a fresh Google ID token, so a stolen unlocked phone
 * cannot delete the account in one tap.
 */
export const deleteAccountBody = t.Object({
  password: t.Optional(t.String({ maxLength: 256 })),
  idToken: t.Optional(t.String({ maxLength: 4096 })),
});

export const changePasswordBody = t.Object({
  current: t.Optional(t.String({ maxLength: 256 })),
  next: t.String({ minLength: 8, maxLength: 256 }),
  signOutOthers: t.Boolean(),
});

export const phoneBody = t.Object({ idToken: t.String({ maxLength: 4096 }) });

export const googleLinkBody = t.Object({ idToken: t.String({ maxLength: 4096 }) });

export const acceptPolicyBody = t.Object({
  version: t.String({ minLength: 1, maxLength: 16 }),
  forUserId: t.Optional(uuid()),
});

export const backupKeyBody = t.Object({ key: t.String({ pattern: '^[A-Za-z0-9+/]{43}=$' }) });
