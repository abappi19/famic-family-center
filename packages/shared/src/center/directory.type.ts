import type { MediaRules } from '@famic/crypto';

export type FamilyRole = 'admin' | 'member' | 'child';

export type Family = {
  id: string;
  name: string;
  currency: string;
  /** Null until the first refresh after this version, which means everything is allowed. */
  mediaRules: MediaRules | null;
  role: FamilyRole;
  /** Pending: joined by invite and waiting for an admin to approve. */
  status: 'pending' | 'active';
  /** The owner. */
  createdBy: string;
};

export type FamilyMember = {
  id: string;
  username: string;
  fullName: string;
  avatar: number;
  /** The uploaded photo; null (or absent, from an older server) shows the preset. */
  avatarHash?: string | null;
  role: FamilyRole;
  joinedAt: string;
  phone: string | null;
  phoneVerifiedAt: string | null;
  availability: 'busy' | 'away' | null;
};

export type DirectoryDevice = {
  id: string;
  userId: string;
  name: string;
  signingKey: string;
  identityKey: string;
  identityKeySignature: string;
};

/** The three directory GET bodies in one, as that member would get them (`pending` only for admins). */
export type DirectorySnapshot = {
  families: Family[];
  family: { members: FamilyMember[]; pending: FamilyMember[]; role: FamilyRole };
  devices: DirectoryDevice[];
};
