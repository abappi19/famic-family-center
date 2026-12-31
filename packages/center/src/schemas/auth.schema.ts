import { t } from '../utils/schema.util';

export const googleSignInBody = t.Object({
  idToken: t.String({ maxLength: 4096 }),
  adult: t.Optional(t.Boolean()),
  policyVersion: t.Optional(t.String({ maxLength: 16 })),
  /** Needed to create a member on an invite-only center. Not spent here. */
  invite: t.Optional(t.String({ maxLength: 64 })),
});
