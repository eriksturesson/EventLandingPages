import { BackendError, httpErrorFormatter } from 'backend-error';
import type { Request, Response } from 'express';
import { auth, db } from '../firebaseSettings';
import { inviteAdminService } from '../services/inviteAdminService';

export async function inviteAdminController(req: Request, res: Response): Promise<any> {
   try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
         throw BackendError.Unauthorized('Missing or invalid Authorization header.');
      }
      const idToken = authHeader.split('Bearer ')[1];
      const decodedToken = await auth.verifyIdToken(idToken);
      const uidFromToken = decodedToken.uid;
      const emailFromToken = decodedToken.email;
      if (!uidFromToken || !emailFromToken) {
         throw BackendError.Unauthorized('Invalid token: missing user ID or email.');
      }
      const { email, role, websiteID } = req.body;
      if (!websiteID || typeof websiteID !== 'string' || !/^[A-Za-z0-9_-]+$/.test(websiteID)) {
         throw BackendError.BadRequest('Invalid websiteID.');
      }
      const inviterRoleSnap = await db.ref(`admins/${websiteID}/${uidFromToken}`).get();

      if (!inviterRoleSnap.exists() || inviterRoleSnap.child('active').val() !== true) {
         throw BackendError.Forbidden('User has no role on this website.');
      }
      const inviterRole = inviterRoleSnap.child('role').val();
      if (inviterRole !== 'admin' && inviterRole !== 'superuser') {
         throw BackendError.Forbidden('User does not have permission to invite admins.');
      }
      if (!email || typeof email !== 'string') {
         throw BackendError.BadRequest('Email is required and must be a string.');
      }

      if (!role || (role !== 'admin' && role !== 'content creator')) {
         throw BackendError.BadRequest('Role must be either "admin" or "content creator".');
      }


      let inviteID = await inviteAdminService({
         email,
         role,
         websiteID,
         invitedByUserID: uidFromToken,
         invitedByEmail: emailFromToken,
      });

      return res.status(200).json({ data: { inviteID, email, message: 'Admin invite created successfully.' } });
   } catch (error) {
      const err = httpErrorFormatter(error, { trustNativeStatus: false });
      return res.status(err.status).json(err.body);
   }
}
