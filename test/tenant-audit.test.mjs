import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditTenants } from '../tools/tenant-audit.mjs';

function fixture() {
   return [{ websiteIds: { siteA: { websiteID: 'siteA', websiteHostName: 'event.example.invalid' } },
      websites: { siteA: { settings: { siteName: 'Demo' } } },
      admins: { siteA: { uidA: { id: 'uidA', email: 'admin@example.invalid', active: true, role: 'superuser' } } } },
   { users: [{ localId: 'uidA', email: 'ADMIN@example.invalid', emailVerified: true, disabled: false }] }];
}

test('verified tenant with a matching active superuser passes', () => {
   assert.deepEqual(auditTenants(...fixture()), { tenantCount: 1, authUserCount: 1, blockerCount: 0, reviewCount: 0, findings: [] });
});

test('duplicate host, unmapped data, malformed role and unverified user block', () => {
   const [database, auth] = fixture();
   database.websiteIds.siteB = { websiteID: 'siteB', websiteHostName: 'event.example.invalid' };
   database.websites.unmapped = {};
   database.admins.siteB = { uidB: { id: 'wrong', email: 'other@example.invalid', active: true, role: 'superuser' } };
   auth.users[0].emailVerified = false;
   const result = auditTenants(database, auth);
   const codes = result.findings.map(f => f.code);
   for (const code of ['duplicate-hostname', 'unmapped-public-content', 'invalid-admin-record', 'auth-account-not-eligible', 'no-eligible-superuser']) assert.ok(codes.includes(code), code);
   assert.ok(result.blockerCount >= 5);
   assert.equal(JSON.stringify(result).includes('@example.invalid'), false);
});

test('disabled or missing active account blocks, inactive orphan is review only', () => {
   const [database, auth] = fixture();
   database.admins.siteA.orphan = { id: 'orphan', email: 'old@example.invalid', active: false, role: 'admin' };
   auth.users[0].disabled = true;
   assert.ok(auditTenants(database, auth).blockerCount > 0);
   auth.users[0].disabled = false;
   const result = auditTenants(database, auth);
   assert.equal(result.blockerCount, 0);
   assert.equal(result.reviewCount, 1);
});

test('rejects incomplete snapshots and redacts invitation keys', () => {
   assert.throws(() => auditTenants({}, { users: [] }), /full RTDB export/);
   const [database, auth] = fixture();
   assert.throws(() => auditTenants(database, {}), /Auth JSON export/);
   database.invitedAdmins = { siteA: { secretInvite: { email: 'private@example.invalid' } } };
   const result = auditTenants(database, auth);
   assert.equal(result.blockerCount, 1);
   assert.equal(JSON.stringify(result).includes('secretInvite'), false);
   assert.equal(JSON.stringify(result).includes('private@example.invalid'), false);
});
