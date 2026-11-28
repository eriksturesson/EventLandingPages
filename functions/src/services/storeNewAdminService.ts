import { BackendError } from 'backend-error';
import { db } from '../firebaseSettings';
import { DBAdminUser, InvitedAdmin } from '../interfaces/dbInterfaces';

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
   if (!/^[A-Za-z0-9_-]+$/.test(websiteID) || !/^[A-Za-z0-9_-]+$/.test(inviteID)) {
      throw BackendError.BadRequest('Invalid invitation identifier.');
   }
   //Get invitedObject so we know more about the invite
   const invitedRef = db.ref(`invitedAdmins/${websiteID}/${inviteID}`);
   const inviteObjectSnap = await invitedRef.get();
   const inviteData: InvitedAdmin = inviteObjectSnap.val();
   if (!inviteData) throw BackendError.NotFound('Invitation not found');
   const {
      invitedByEmail,
      invitedByUserID,
      invitedAt,
      role,
      websiteID: websiteIDFromInvite,
      accepted,
      email: emailFromInvite,
   } = inviteData;
   if (accepted) throw BackendError.Forbidden('Invitation already used');
   const created = Date.parse(invitedAt);
   if (!Number.isFinite(created) || created > Date.now() || Date.now() - created >= 24 * 60 * 60 * 1000) {
      throw BackendError.Forbidden('Invitation expired');
   }
   if (role !== 'admin' && role !== 'content creator') {
      throw BackendError.Forbidden('Invalid invitation role');
   }
   if (websiteIDFromInvite !== websiteID)
      throw BackendError.BadRequest('Invitation does not match this website');
   if (emailFromInvite.toLowerCase() !== email.toLowerCase())
      throw BackendError.BadRequest('Invitation does not match this account');

   const newAdmin: DBAdminUser = {
      id: userID,
      inviteID: inviteID,
      email: email,
      invitedAt,
      invitedByEmail,
      invitedByUserID,
      active: true,
      role: role,
   };

   const adminRef = db.ref(`admins/${websiteID}/${userID}`);
   const result = await adminRef.transaction((existing) => {
      // Never replace an existing role (including a superuser) using an invitation.
      if (existing !== null) return undefined;
      return newAdmin;
   });
   if (!result.committed) {
      throw BackendError.Conflict('An admin account already exists for this website.');
   }
   await invitedRef.update({ accepted: true });

   return 'Admin Created Successfully';
}
