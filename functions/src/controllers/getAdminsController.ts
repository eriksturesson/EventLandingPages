import { BackendError, httpErrorFormatter } from 'backend-error';
import type { Request, Response } from 'express';
import { auth, db } from '../firebaseSettings';
import { getAdminsAndInvitesService } from '../services/getAdminsService';

export async function getAdminsController(req: Request, res: Response): Promise<any> {
   try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
         throw BackendError.Unauthorized('Missing or invalid Authorization header.');
      }

      const idToken = authHeader.split('Bearer ')[1];
      let decodedToken;
      try { decodedToken = await auth.verifyIdToken(idToken, true); }
      catch { throw BackendError.Unauthorized('Invalid or revoked session.'); }
      if (!decodedToken.email_verified) throw BackendError.Forbidden('Verified account required.');

      const uidFromToken = decodedToken.uid;
      const websiteID = req.headers['x-website-id'] as string;

      if (!websiteID || typeof websiteID !== 'string' || !/^[A-Za-z0-9_-]+$/.test(websiteID)) {
         throw BackendError.BadRequest('websiteID is required in the x-website-id header.');
      }

      const roleSnap = await db.ref(`admins/${websiteID}/${uidFromToken}`).get();

      if (!roleSnap.exists() || roleSnap.child('active').val() !== true) {
         throw BackendError.Forbidden('User has no role on this website.');
      }

      const userRole = roleSnap.child('role').val();
      if (userRole !== 'admin' && userRole !== 'superuser') {
         throw BackendError.Forbidden('User does not have permission to view admins.');
      }
      const { admins, invites } = await getAdminsAndInvitesService(websiteID);
      return res.status(200).json({ admins, invites });
   } catch (error) {
      const err = httpErrorFormatter(error, { trustNativeStatus: false });
      return res.status(err.status).json(err.body);
   }
}
