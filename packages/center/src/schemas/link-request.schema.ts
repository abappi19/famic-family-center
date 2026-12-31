import { t } from '../utils/schema.util';

export const createLinkRequestBody = t.Object({
  publicKey: t.String({ minLength: 40, maxLength: 64 }),
  name: t.String({ minLength: 1, maxLength: 80 }),
  platform: t.Optional(t.Union([t.Literal('android'), t.Literal('web')])),
});

export const waitLinkRequestQuery = t.Object({ wait: t.Optional(t.String()) });

export const approveLinkRequestBody = t.Object({ publicKey: t.String({ maxLength: 64 }) });
