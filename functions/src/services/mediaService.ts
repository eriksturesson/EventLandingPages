import { BackendError } from 'backend-error';
import { randomUUID } from 'node:crypto';
import { auth, db, app } from '../firebaseSettings';
import { getStorage } from 'firebase-admin/storage';

export const MAX_MEDIA_BYTES = 5 * 1024 * 1024;
const segment = /^[A-Za-z0-9_-]{1,128}$/;
const filename = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,199}$/;
const mediaTypes: Record<string, string> = {
   'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif',
   'image/webp': 'webp', 'video/mp4': 'mp4', 'video/webm': 'webm',
};

export function validateMedia(contentType: string, data: Buffer): string {
   if (!Buffer.isBuffer(data) || data.length === 0 || data.length > MAX_MEDIA_BYTES)
      throw BackendError.BadRequest('Media must be between 1 byte and 5 MiB.');
   const ext = mediaTypes[contentType];
   if (!ext) throw BackendError.BadRequest('Unsupported media type.');
   const ascii = (start: number, end: number) => data.subarray(start, end).toString('ascii');
   const hex = (end: number) => data.subarray(0, end).toString('hex');
   const matches = (ext === 'jpg' && hex(3) === 'ffd8ff') ||
      (ext === 'png' && hex(8) === '89504e470d0a1a0a') ||
      (ext === 'gif' && ['GIF87a', 'GIF89a'].includes(ascii(0, 6))) ||
      (ext === 'webp' && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') ||
      (ext === 'mp4' && ascii(4, 8) === 'ftyp') ||
      (ext === 'webm' && hex(4) === '1a45dfa3');
   if (!matches) throw BackendError.BadRequest('Media does not match the declared type.');
   return ext;
}

export async function requireMediaEditor(authorization: string | undefined, websiteID: string): Promise<void> {
   if (!segment.test(websiteID)) throw BackendError.BadRequest('Invalid site identifier.');
   if (!authorization?.startsWith('Bearer ')) throw BackendError.Unauthorized('Authentication required.');
   let token;
   try {
      token = await auth.verifyIdToken(authorization.slice(7), true);
   } catch {
      throw BackendError.Unauthorized('Invalid or revoked session.');
   }
   if (!token.email_verified || !token.uid || /[.#$\[\]/\u0000-\u001f\u007f]/.test(token.uid))
      throw BackendError.Forbidden('Verified account required.');
   const role = (await db.ref(`admins/${websiteID}/${token.uid}`).get()).val();
   if (role?.active !== true || !['admin', 'superuser', 'content creator'].includes(role.role))
      throw BackendError.Forbidden('Active site editor required.');
}

function bucket() {
   // Never accept a bucket identifier from the browser.
   const configured = process.env.STORAGE_BUCKET;
   if (!configured || !/^[a-z0-9][a-z0-9._-]+[a-z0-9]$/.test(configured))
      throw new Error('STORAGE_BUCKET must be configured by the deployer.');
   return getStorage(app).bucket(configured);
}

export async function uploadMedia(authorization: string | undefined, websiteID: string, itemID: string, contentType: string, data: Buffer): Promise<string> {
   await requireMediaEditor(authorization, websiteID);
   if (!segment.test(itemID)) throw BackendError.BadRequest('Invalid media item identifier.');
   const ext = validateMedia(contentType, data);
   const path = `websites/${websiteID}/${itemID}/${randomUUID()}.${ext}`;
   await bucket().file(path).save(data, {
      resumable: false,
      preconditionOpts: { ifGenerationMatch: 0 },
      metadata: { contentType, cacheControl: 'public, max-age=3600', metadata: { firebaseStorageDownloadTokens: randomUUID() } },
   });
   return path;
}

export async function deleteMedia(authorization: string | undefined, websiteID: string, path: string): Promise<void> {
   await requireMediaEditor(authorization, websiteID);
   const parts = path.split('/');
   if (parts.length !== 4 || parts[0] !== 'websites' || parts[1] !== websiteID ||
       !segment.test(parts[2]) || !filename.test(parts[3]))
      throw BackendError.BadRequest('Invalid site media path.');
   await bucket().file(path).delete({ ignoreNotFound: true });
}
