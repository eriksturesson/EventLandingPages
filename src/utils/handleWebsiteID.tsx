import { ref, get } from 'firebase/database';
import { DBWebsiteIdKey } from '../interfaces/dbInterfaces';
import { db } from './firebase';

// Provision hostname mappings through a trusted Firebase project administrator.
// Public page visits must never create or modify tenants.
export async function handleWebSiteID(): Promise<string> {
   const hostname = window.location.hostname;
   const snapshot = await get(ref(db, 'websiteIds'));
   const data = (snapshot.val() ?? {}) as DBWebsiteIdKey;
   const match = Object.entries(data).find(([id, entry]) =>
      entry.websiteHostName === hostname && entry.websiteID === id
   );
   return match?.[0] ?? '';
}
