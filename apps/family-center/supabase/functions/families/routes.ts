import {
  acceptRelationshipBody,
  createFamilyBody,
  createInviteBody,
  relationshipPairBody,
  setRelationshipBody,
  transferOwnerBody,
  updateFamilyBody,
  updateMemberBody,
} from '@famic/center/schemas/family.schema';
import { ageBandOf } from '@famic/center/services/birthdate.service';
import { requireMember } from '@famic/center/services/family-access.service';
import {
  familiesOf,
  familyDetail,
  familyDevices,
} from '@famic/center/services/family-directory.service';
import { announceMemberEvent } from '@famic/center/services/family-events.service';
import {
  approveMember,
  assertMayCreateFamily,
  createFamily,
  deleteFamily,
  getFamily,
  listMembers,
  removeMember,
  setRole,
  transferOwnership,
  updateFamily,
} from '@famic/center/services/family.service';
import { endCenterAccess, recordAccessNotice } from '@famic/center/services/member-access.service';
import { createInvite, listInvites, revokeInvite } from '@famic/center/services/invite.service';
import {
  acceptRelationship,
  listRelationships,
  removeRelationship,
  setRelationship,
} from '@famic/center/services/relationship.service';
import { status } from '@famic/center/utils/http-error.util';

import { route } from '../_shared/handler';
import { waitUntil } from '../_shared/runtime';

/** The `/families` routes of `packages/center/src/routes/families`, without `/sync`, expenses and todos. */
export const routes = [
  route({
    method: 'GET',
    path: '/families',
    auth: true,
    handle: async ({ auth }) => ({ families: await familiesOf(auth.user.id) }),
  }),
  route({
    method: 'POST',
    path: '/families',
    auth: true,
    body: createFamilyBody,
    handle: async ({ auth, body }) => {
      await assertMayCreateFamily();
      return { family: { ...(await createFamily(auth.user.id, body)), role: 'admin' } };
    },
  }),
  route({
    method: 'GET',
    path: '/families/:id',
    auth: true,
    handle: ({ auth, params }) => familyDetail(params.id!, auth.user.id),
  }),
  route({
    method: 'PATCH',
    path: '/families/:id',
    auth: true,
    body: updateFamilyBody,
    handle: async ({ auth, params, body }) => ({
      family: await updateFamily(params.id!, auth.user.id, body),
    }),
  }),
  route({
    method: 'DELETE',
    path: '/families/:id',
    auth: true,
    handle: async ({ auth, params }) => {
      await deleteFamily(params.id!, auth.user.id);
      return { ok: true };
    },
  }),
  route({
    method: 'GET',
    path: '/families/:id/members',
    auth: true,
    handle: async ({ auth, params }) => {
      await requireMember(params.id!, auth.user.id);
      return { members: await listMembers(params.id!) };
    },
  }),
  route({
    method: 'PATCH',
    path: '/families/:id/members/:userId',
    auth: true,
    body: updateMemberBody,
    handle: async ({ auth, params, body }) => {
      const { id, userId } = params as { id: string; userId: string };
      await requireMember(id, auth.user.id, 'admin');
      if (body.status) {
        await approveMember(id, userId);
        waitUntil(announceMemberEvent(id, 'approved', auth.user.id, userId));
      }
      if (body.role) await setRole(id, userId, body.role, auth.user.id);
      return { ok: true };
    },
  }),
  /** An admin removes somebody or declines a request, or anybody leaves by removing themselves. */
  route({
    method: 'DELETE',
    path: '/families/:id/members/:userId',
    auth: true,
    handle: async ({ auth, params }) => {
      const { id, userId } = params as { id: string; userId: string };
      const self = userId === auth.user.id;
      await requireMember(id, auth.user.id, self ? undefined : 'admin', self);
      // Leaving would end a parent's view; a child under 13 is removed by an admin instead.
      if (self && (await ageBandOf(userId)) === 'under13') {
        throw status(403, { error: 'Ask a parent to remove you' });
      }
      const was = await removeMember(id, userId);
      const event = self ? 'left' : was === 'pending' ? 'declined' : 'removed';
      // Withdrawing a request is not "left the family": nobody was told they were in.
      if (was && !(was === 'pending' && self))
        await announceMemberEvent(id, event, auth.user.id, userId);
      // After the notice, which needs the devices. A declined request never had access to end.
      if (was === 'active') await endCenterAccess(userId, self ? 'left' : 'removed', id);
      // A refusal is told to the requester, who can read it in `GET /me`.
      if (was === 'pending' && !self) await recordAccessNotice(userId, 'rejected', id);
      return { ok: true };
    },
  }),
  route({
    method: 'GET',
    path: '/families/:id/invites',
    auth: true,
    handle: async ({ auth, params }) => {
      await requireMember(params.id!, auth.user.id, 'admin');
      return { invites: await listInvites(params.id!) };
    },
  }),
  route({
    method: 'POST',
    path: '/families/:id/invites',
    auth: true,
    body: createInviteBody,
    handle: async ({ auth, params, body }) => {
      await requireMember(params.id!, auth.user.id, 'admin');
      return { invite: await createInvite(params.id!, auth.user.id, body?.email) };
    },
  }),
  route({
    method: 'DELETE',
    path: '/families/:id/invites/:code',
    auth: true,
    handle: async ({ auth, params }) => {
      await requireMember(params.id!, auth.user.id, 'admin');
      await revokeInvite(params.id!, params.code!);
      return { ok: true };
    },
  }),
  route({
    method: 'PUT',
    path: '/families/:id/owner',
    auth: true,
    body: transferOwnerBody,
    handle: async ({ auth, params, body }) => {
      await requireMember(params.id!, auth.user.id);
      if ((await getFamily(params.id!)).createdBy !== auth.user.id) {
        throw status(403, { error: 'Only the owner can hand the family over' });
      }
      await transferOwnership(params.id!, body.userId);
      return { ok: true };
    },
  }),
  route({
    method: 'GET',
    path: '/families/:id/devices',
    auth: true,
    handle: async ({ auth, params }) => ({
      devices: await familyDevices(params.id!, auth.user.id),
    }),
  }),
  route({
    method: 'GET',
    path: '/families/:id/relationships',
    auth: true,
    handle: async ({ auth, params }) => {
      await requireMember(params.id!, auth.user.id);
      return { relationships: await listRelationships(params.id!) };
    },
  }),
  route({
    method: 'PUT',
    path: '/families/:id/relationships',
    auth: true,
    body: setRelationshipBody,
    handle: async ({ auth, params, body }) => {
      const me = await requireMember(params.id!, auth.user.id);
      if (me.role !== 'admin' && auth.user.id !== body.userId && auth.user.id !== body.otherId) {
        throw status(403, { error: 'Ask a family admin to set this' });
      }
      await setRelationship(params.id!, auth.user.id, body);
      return { ok: true };
    },
  }),
  route({
    method: 'PATCH',
    path: '/families/:id/relationships',
    auth: true,
    body: acceptRelationshipBody,
    handle: async ({ auth, params, body }) => {
      await requireMember(params.id!, auth.user.id);
      await acceptRelationship(
        params.id!,
        auth.user.id,
        body.userId ?? auth.user.id,
        body.otherId,
        body.label,
      );
      return { ok: true };
    },
  }),
  route({
    method: 'DELETE',
    path: '/families/:id/relationships',
    auth: true,
    body: relationshipPairBody,
    handle: async ({ auth, params, body }) => {
      const me = await requireMember(params.id!, auth.user.id);
      const party = auth.user.id === body.userId || auth.user.id === body.otherId;
      if (me.role !== 'admin' && (!party || (await ageBandOf(auth.user.id)) === 'under13')) {
        throw status(403, { error: 'Ask a family admin to remove this' });
      }
      await removeRelationship(params.id!, body.userId, body.otherId);
      return { ok: true };
    },
  }),
];
