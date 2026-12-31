// zod/mini, not classic zod: the same checks at about a fifth of the size in the web bundle.
import * as z from 'zod/mini';

export const connectSchema = z.object({
  url: z.string().check(z.trim(), z.minLength(1, 'Enter the Supabase URL')),
});

/** `setupToken` is only asked for on a center that has not been claimed yet. */
export const finishAddSchema = z.object({
  password: z.string().check(z.minLength(8, 'At least 8 characters')),
  setupToken: z.optional(z.string().check(z.trim())),
});

export const centerPasswordSchema = z.object({
  password: z.string().check(z.minLength(1, 'Enter the operator password')),
});

const MB = 1024 * 1024;

const int = (min: number, max: number, minMessage?: string, maxMessage?: string) =>
  z.coerce.number().check(z.int(), z.gte(min, minMessage), z.lte(max, maxMessage));

/** The form's values for the wizard's first steps. Sizes are in megabytes here, bytes on the wire. */
export const wizardSchema = z.object({
  name: z
    .string()
    .check(z.trim(), z.minLength(1, 'Name the center'), z.maxLength(60, 'At most 60 characters')),
  attachments: z.boolean(),
  uploadMb: int(1, 50, 'At least 1 MB', 'At most 50 MB'),
  signup: z.enum(['open', 'invite']),
  families: z.enum(['single', 'multi']),
});
export type WizardValues = z.infer<typeof wizardSchema>;

export const familySchema = z.object({
  name: z.string().check(z.trim(), z.minLength(1, 'Name the family'), z.maxLength(60)),
});

export const settingsSchema = z.extend(wizardSchema, {
  accent: z.string().check(z.trim(), z.regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #5b7db1')),
  description: z.string().check(z.maxLength(280, 'At most 280 characters')),
  createFamily: z.enum(['anyone', 'operator']),
  maxMembers: int(1, 500),
  retentionDays: int(0, 3650, '0 keeps everything'),
  pushGateway: z.boolean(),
  linkPreviews: z.boolean(),
  gifs: z.boolean(),
});
export type SettingsValues = z.infer<typeof settingsSchema>;

export const toBytes = (mb: number) => mb * MB;
export const toMb = (bytes: number) => Math.round(bytes / MB);
