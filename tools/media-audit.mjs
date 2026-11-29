// Read-only comparison of operator-provided RTDB and Storage snapshots.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const canonical = String.raw`websites/[A-Za-z0-9_-]{1,128}/[A-Za-z0-9_-]{1,128}/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(?:jpg|png|gif|webp|mp4|webm)`;
const isCanonical = new RegExp(`^${canonical}$`);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function auditMedia(database, inventory) {
   if (!object(database) || !object(database.websites) || !object(database.websiteIds))
      throw new Error('Expected a full RTDB export containing websites and websiteIds.');
   if (!Array.isArray(inventory) || inventory.some(path => typeof path !== 'string' || !path))
      throw new Error('Expected a JSON array of nonempty Storage object paths.');
   const paths = [...new Set(inventory)].sort();
   const candidates = paths.filter(path => isCanonical.test(path));
   const retained = new Set();
   const pending = [database];
   while (pending.length) {
      const value = pending.pop();
      if (typeof value === 'string') {
         // Match references in raw strings, gs:// URLs, Firebase download URLs and HTML.
         // A reference in any bucket is conservatively treated as retained.
         const normalized = value.replace(/%2f/gi, '/').replace(/%2e/gi, '.');
         for (const match of normalized.matchAll(new RegExp(canonical, 'g'))) retained.add(match[0]);
      } else if (value && typeof value === 'object') {
         for (const child of Object.values(value)) pending.push(child);
      }
   }
   return {
      referenced: candidates.filter(path => retained.has(path)),
      unreferencedInSnapshot: candidates.filter(path => !retained.has(path)),
      ignoredNoncanonical: paths.filter(path => !isCanonical.test(path)),
   };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
   try {
      if (process.argv.length !== 4) throw new Error('Usage: node tools/media-audit.mjs rtdb-export.json storage-paths.json');
      const [database, inventory] = process.argv.slice(2).map(path => JSON.parse(readFileSync(path, 'utf8')));
      console.log(JSON.stringify(auditMedia(database, inventory), null, 2));
   } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
   }
}
