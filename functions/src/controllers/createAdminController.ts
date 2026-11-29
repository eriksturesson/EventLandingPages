import { BackendError, httpErrorFormatter } from 'backend-error';
import type { Request, Response } from 'express';
import { auth } from '../firebaseSettings';
import { storeNewAdminService } from '../services/storeNewAdminService';

export async function createAdminController(req: Request, res: Response): Promise<any> {
   try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
         throw BackendError.Unauthorized('Missing or invalid Authorization header.');
      }
      const idToken = authHeader.split('Bearer ')[1];
      let decodedToken;
      try { decodedToken = await auth.verifyIdToken(idToken, true); }
      catch { throw BackendError.Unauthorized('Invalid or revoked session.'); }
      const uidFromToken = decodedToken.uid;
      if (!decodedToken.email || !decodedToken.email_verified) {
         throw BackendError.Forbidden('Verify your email before accepting an invitation.');
      }

      const { email, websiteID, inviteID } = req.body;

      if (!inviteID || typeof inviteID !== 'string' || inviteID.trim() === '') {
         throw BackendError.BadRequest('inviteID is required and must be a non-empty string.');
      }
      if (!email || typeof email !== 'string') {
         throw BackendError.BadRequest('Email is required and must be a string.');
      }

      if (!websiteID || typeof websiteID !== 'string' || websiteID.trim() === '') {
         throw BackendError.BadRequest('websiteID is required and must be a non-empty string.');
      }

      if (decodedToken.email.toLowerCase() !== email.trim().toLowerCase()) {
         throw BackendError.Forbidden('Invitation email does not match the signed-in account.');
      }
      const doneString = await storeNewAdminService({ email: decodedToken.email, userID: uidFromToken, websiteID, inviteID });

      return res.status(200).json({ message: doneString });
   } catch (error) {
      const err = httpErrorFormatter(error, { trustNativeStatus: false });
      return res.status(err.status).json(err.body);
   }
}
