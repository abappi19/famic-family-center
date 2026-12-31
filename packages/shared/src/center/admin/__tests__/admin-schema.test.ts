import { describe, expect, it } from 'vitest';

import { finishAddSchema, settingsSchema } from '../admin.schema';

describe('admin schemas', () => {
  it('needs an 8 character password', () => {
    expect(finishAddSchema.safeParse({ password: 'short' }).success).toBe(false);
    expect(finishAddSchema.safeParse({ password: 'long enough' }).success).toBe(true);
  });
  it('coerces the number fields a form sends as text', () => {
    const parsed = settingsSchema.parse({
      name: 'A',
      attachments: true,
      uploadMb: '25',
      signup: 'invite',
      families: 'single',
      accent: '#5b7db1',
      description: '',
      createFamily: 'operator',
      maxMembers: '12',
      retentionDays: '0',
      pushGateway: false,
      linkPreviews: true,
      gifs: false,
    });
    expect(parsed.uploadMb).toBe(25);
    expect(parsed.retentionDays).toBe(0);
  });
});
