import { BackendError } from 'backend-error';
import { randomUUID } from 'node:crypto';
import { db } from '../firebaseSettings';
import { DBAdminUser, InvitedAdmin } from '../interfaces/dbInterfaces';

type ClaimableInvite = InvitedAdmin & { claimedByUserID?: string; grantAttemptID?: string };

export async function storeNewAdminService({
   websiteID,
   userID,
   email,
   inviteID,
}: {
   websiteID: string;
   userID: string;
   email: string;
   inviteID: string;
}): Promise<string> {
   if (!/^[A-Za-z0-9_-]+$/.test(websiteID) || !/^[A-Za-z0-9_-]+$/.test(inviteID) ||
       !userID || /[.#$\[\]/\u0000-\u001f\u007f]/.test(userID)) {
      throw BackendError.BadRequest('Invalid invitation identifier.');
   }

   const invitedRef = db.ref(`invitedAdmins/${websiteID}/${inviteID}`);
   const adminRef = db.ref(`admins/${websiteID}/${userID}`);
   const matches = (invite: ClaimableInvite, admin: DBAdminUser | null) =>
      !!admin && admin.id === userID && admin.inviteID === inviteID &&
      admin.active === true && admin.role === invite.role &&
      typeof admin.email === 'string' && admin.email.toLowerCase() === email.toLowerCase();

   const validIdentity = (invite: ClaimableInvite) =>
      invite.websiteID === websiteID && invite.inviteID === inviteID &&
      (invite.role === 'admin' || invite.role === 'content creator') &&
      typeof invite.email === 'string' && invite.email.toLowerCase() === email.toLowerCase();

   const unexpired = (invite: ClaimableInvite) => {
      const created = Date.parse(invite.invitedAt);
      const now = Date.now();
      return Number.isFinite(created) && created <= now && now - created < 24 * 60 * 60 * 1000;
   };

   // A previous partial success can be acknowledged, but must never grant a new
   // or changed role after expiry, acceptance, or revocation.
   const attemptID = randomUUID();
   const previousAdmin: DBAdminUser | null = (await adminRef.get()).val();
   const claim = await invitedRef.transaction((invite: ClaimableInvite | null) => {
      // Return null rather than aborting on an empty local transaction cache.
      if (!invite) return null;
      if (!validIdentity(invite) || (invite.claimedByUserID && invite.claimedByUserID !== userID)) return undefined;
      // Only the first successful claim gets permission to create a role. A
      // later retry can acknowledge an existing matching role, never recreate it.
      if (invite.claimedByUserID || invite.accepted || !unexpired(invite)) {
         if (invite.claimedByUserID !== userID || !matches(invite, previousAdmin)) return undefined;
         return invite;
      }
      return { ...invite, claimedByUserID: userID, grantAttemptID: attemptID };
   });
   const invite: ClaimableInvite | null = claim.snapshot.val();
   if (!claim.committed || !invite || invite.claimedByUserID !== userID) {
      throw BackendError.Forbidden('Invitation is invalid, expired, or already used.');
   }

   const newAdmin: DBAdminUser = {
      id: userID,
      inviteID,
      email,
      invitedAt: invite.invitedAt,
      invitedByEmail: invite.invitedByEmail,
      invitedByUserID: invite.invitedByUserID,
      active: true,
      role: invite.role,
   };

   const result = await adminRef.transaction((existing: DBAdminUser | null) => {
      if (matches(invite, existing)) return existing;
      if (existing !== null) return undefined;
      if (invite.grantAttemptID !== attemptID || invite.accepted || !unexpired(invite)) return null;
      return newAdmin;
   });
   if (!result.committed || !matches(invite, result.snapshot.val())) {
      throw BackendError.Conflict('An admin account already exists or the invitation expired.');
   }

   // A retry after an interrupted final write reaches this same operation.
   // Never mark a different claim as accepted.
   const finished = await invitedRef.transaction((current: ClaimableInvite | null) => {
      if (!current) return null;
      if (current.claimedByUserID !== userID || !validIdentity(current) ||
          current.role !== invite.role) return undefined;
      return { ...current, accepted: true };
   });
   const finalized: ClaimableInvite | null = finished.snapshot.val();
   if (!finished.committed || !finalized || finalized.accepted !== true || finalized.claimedByUserID !== userID) {
      throw BackendError.Conflict('Invitation could not be finalized.');
   }

   // If an operator removed or disabled the role during finalization, fail
   // closed. Never recreate the role on a retry using the consumed invitation.
   if (!matches(invite, (await adminRef.get()).val())) {
      throw BackendError.Conflict('Admin access changed. Request a new invitation.');
   }
   return 'Admin Created Successfully';
}
