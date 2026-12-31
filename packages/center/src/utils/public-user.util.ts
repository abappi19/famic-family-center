import type { User } from '../db/schema';

/** The user row holds nothing secret (no password), so it is what the app sees. */
export type PublicUser = User;

export const toPublicUser = (user: User): PublicUser => user;
