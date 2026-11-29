import { getDownloadURL, ref } from 'firebase/storage';
import { auth, storage, uploadMediaURL, deleteMediaURL } from './firebase';

export const allowedMediaTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'video/mp4', 'video/webm'];
export const MAX_MEDIA_BYTES = 5 * 1024 * 1024;

async function headers(websiteID: string) {
   const user = auth.currentUser;
   if (!user) throw new Error('Sign in to edit media.');
   return { Authorization: 'Bearer ' + await user.getIdToken(), 'x-website-id': websiteID };
}

export async function uploadSiteMedia(websiteID: string, itemID: string, file: File): Promise<string> {
   if (!allowedMediaTypes.includes(file.type) || file.size === 0 || file.size > MAX_MEDIA_BYTES)
      throw new Error('Unsupported media or file size.');
   const response = await fetch(uploadMediaURL, {
      method: 'POST',
      headers: { ...await headers(websiteID), 'x-media-item-id': itemID, 'Content-Type': file.type },
      body: file,
   });
   if (!response.ok) throw new Error('Media upload rejected.');
   const result = await response.json();
   if (typeof result.path !== 'string' || !result.path.startsWith(`websites/${websiteID}/${itemID}/`))
      throw new Error('Unexpected media path.');
   return getDownloadURL(ref(storage, result.path));
}

export async function deleteSiteMedia(websiteID: string, itemID: string, url?: string): Promise<void> {
   if (!url) return;
   // Never interpret external images or local placeholder assets as storage paths.
   let object;
   try {
      if (!/^(https?:\/\/|gs:\/\/)/.test(url)) return;
      object = ref(storage, url);
   } catch {
      return;
   }
   if (object.bucket !== ref(storage).bucket || !object.fullPath.startsWith(`websites/${websiteID}/${itemID}/`)) return;
   const response = await fetch(deleteMediaURL, {
      method: 'POST',
      headers: { ...await headers(websiteID), 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: object.fullPath }),
   });
   if (!response.ok) throw new Error('Media deletion rejected.');
}
