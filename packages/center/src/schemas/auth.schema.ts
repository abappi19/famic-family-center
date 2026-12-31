import { t } from '../utils/schema.util';

export const signupBody = t.Object({
  username: t.String({ pattern: '^[A-Za-z0-9_.]{3,32}$' }),
  fullName: t.String({ minLength: 1, maxLength: 124 }),
  password: t.String({ minLength: 8, maxLength: 256 }),
  /** The person ticked "I am 18 or older". False means a parent must accept the terms. */
  adult: t.Optional(t.Boolean()),
  policyVersion: t.Optional(t.String({ maxLength: 16 })),
  /** The invite being signed up with; required when the center's signup is `invite`. Not spent here. */
  invite: t.Optional(t.String({ maxLength: 64 })),
});

export const loginBody = t.Object({
  username: t.String({ maxLength: 32 }),
  password: t.String({ maxLength: 256 }),
});

export const googleSignInBody = t.Object({
  idToken: t.String({ maxLength: 4096 }),
  adult: t.Optional(t.Boolean()),
  policyVersion: t.Optional(t.String({ maxLength: 16 })),
  /** As at sign-up: needed to create a member on an invite-only center. Not spent here. */
  invite: t.Optional(t.String({ maxLength: 64 })),
});
