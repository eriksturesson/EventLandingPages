// HOME-470: offline, read-only pre-migration audit. Never consumes live credentials.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]+$/.test(value);
const email = value => typeof value === 'string' && value.trim() && value.trim().toLowerCase();
const hostname = value => typeof value === 'string' && value.length <= 253 &&
   value.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
const roles = new Set(['admin', 'superuser', 'content creator']);

export function auditTenants(database, authExport) {
   if (!object(database) || !['websiteIds', 'websites', 'admins'].every(key => object(database[key])) ||
       !Object.keys(database.websiteIds).length || !object(authExport) || !Array.isArray(authExport.users)) {
      throw new Error('Expected a nonempty tenant mapping, websites and admins in a full RTDB export, and a Firebase Auth JSON export with users.');
   }
   const findings = [];
   const add = (severity, code, path) => findings.push({ severity, code, path });
   const users = new Map();
   for (const [index, user] of authExport.users.entries()) {
      if (!object(user) || typeof user.localId !== 'string' || !user.localId || users.has(user.localId)) {
         add('blocker', 'invalid-or-duplicate-auth-uid', `auth/users/${index}`);
         continue;
      }
      users.set(user.localId, user);
   }
   const mapped = new Set(Object.keys(database.websiteIds));
   const hosts = new Map();
   const validSuperusers = new Set();
   for (const [id, mapping] of Object.entries(database.websiteIds)) {
      const path = `websiteIds/${id}`;
      if (!identifier(id) || !object(mapping) || mapping.websiteID !== id || !hostname(mapping.websiteHostName)) {
         add('blocker', 'invalid-mapping', path);
         continue;
      }
      if (hosts.has(mapping.websiteHostName)) add('blocker', 'duplicate-hostname', path);
      hosts.set(mapping.websiteHostName, id);
      if (!Object.hasOwn(database.websites, id)) add('review', 'mapped-site-without-content', path);
   }
   for (const [id, content] of Object.entries(database.websites)) {
      if (!mapped.has(id)) add('blocker', 'unmapped-public-content', `websites/${id}`);
      if (!object(content)) add('blocker', 'invalid-site-content', `websites/${id}`);
   }
   for (const [id, admins] of Object.entries(database.admins)) {
      if (!mapped.has(id)) add('blocker', 'unmapped-admin-tenant', `admins/${id}`);
      if (!object(admins)) {
         add('blocker', 'invalid-admin-map', `admins/${id}`);
         continue;
      }
      for (const [uid, admin] of Object.entries(admins)) {
         const path = `admins/${id}/${uid}`;
         if (!object(admin) || admin.id !== uid || !roles.has(admin.role) || typeof admin.active !== 'boolean' || !email(admin.email)) {
            add('blocker', 'invalid-admin-record', path);
            continue;
         }
         const user = users.get(uid);
         const severity = admin.active ? 'blocker' : 'review';
         if (!user) add(severity, 'missing-auth-user', path);
         else if (user.disabled === true || (user.disabled !== undefined && user.disabled !== false) || user.emailVerified !== true || email(user.email) !== email(admin.email)) {
            add(severity, 'auth-account-not-eligible', path);
         } else if (admin.active && admin.role === 'superuser') validSuperusers.add(id);
      }
   }
   for (const id of mapped) {
      if (!validSuperusers.has(id)) add('blocker', 'no-eligible-superuser', `admins/${id}`);
   }
   if (database.invitedAdmins !== undefined && !object(database.invitedAdmins)) {
      add('blocker', 'invalid-invite-root', 'invitedAdmins');
   } else {
      for (const [id, invites] of Object.entries(database.invitedAdmins ?? {})) {
         if (!mapped.has(id) || !object(invites)) {
            add('blocker', 'invalid-invite-tenant', `invitedAdmins/${id}`);
            continue;
         }
         // Do not include invitation IDs or emails in the output; review the private snapshot.
         for (const [key, invite] of Object.entries(invites)) {
            if (!object(invite) || !identifier(key) || invite.inviteID !== key || invite.websiteID !== id || !email(invite.email) ||
                !['admin', 'content creator'].includes(invite.role) || typeof invite.accepted !== 'boolean' ||
                !Number.isFinite(Date.parse(invite.invitedAt))) {
               add('blocker', 'invalid-legacy-invitation', `invitedAdmins/${id}`);
            }
         }
      }
   }
   return {
      tenantCount: mapped.size,
      authUserCount: users.size,
      blockerCount: findings.filter(f => f.severity === 'blocker').length,
      reviewCount: findings.filter(f => f.severity === 'review').length,
      findings,
   };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
   try {
      if (process.argv.length !== 4) throw new Error('usage');
      const [database, authExport] = process.argv.slice(2).map(path => JSON.parse(readFileSync(path, 'utf8')));
      const result = auditTenants(database, authExport);
      console.log(JSON.stringify(result, null, 2));
      if (result.blockerCount) process.exitCode = 1;
   } catch {
      // JSON parse errors can include private source text. Never echo them.
      console.error('Tenant audit could not read or validate both snapshots. Usage: node tools/tenant-audit.mjs rtdb-export.json auth-export.json');
      process.exitCode = 1;
   }
}
