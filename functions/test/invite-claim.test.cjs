const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');

test('admin invitation claims, retries and role preservation against RTDB emulator', { timeout: 45000 }, async () => {
   const host = process.env.FIREBASE_DATABASE_EMULATOR_HOST;
   assert.match(host || '', /^(localhost|127\.0\.0\.1):9000$/, 'only run against local demo emulator');
   const projectId = 'demo-eventlandingpages-ci';
   const app = initializeApp({ projectId, databaseURL: 'https://' + projectId + '.firebaseio.com' }, 'invite-test-' + randomUUID());
   const db = getDatabase(app);
   const settingsPath = require.resolve('../lib/firebaseSettings.js');
   // Inject the explicitly demo-only database; never load production credentials.
   let interruptFinalization = false;
   let interruptGrant = false;
   const serviceDb = { ref(path) {
      const ref = db.ref(path);
      if (interruptGrant && path.startsWith('admins/')) {
         ref.transaction = async () => { throw new Error('Synthetic interrupted grant'); };
      }
      if (path.startsWith('invitedAdmins/')) {
         const original = ref.transaction.bind(ref);
         ref.transaction = (fn, ...args) => {
            if (!interruptFinalization) return original(fn, ...args);
            return original((value) => {
               const result = fn(value);
               if (result && result.accepted === true) return undefined;
               return result;
            }, ...args);
         };
      }
      return ref;
   }};
   require.cache[settingsPath] = { id: settingsPath, filename: settingsPath, loaded: true, exports: { db: serviceDb } };
   const { storeNewAdminService: accept } = require('../lib/services/storeNewAdminService.js');
   const site = 'test-' + randomUUID();
   const email = 'synthetic@example.invalid';
   async function seed(id, extra = {}) {
      await db.ref('invitedAdmins/' + site + '/' + id).set({
         websiteID: site, inviteID: id, email, role: 'content creator',
         invitedByUserID: 'issuer', invitedByEmail: 'issuer@example.invalid',
         invitedAt: new Date().toISOString(), accepted: false, ...extra,
      });
   }
   const args = (inviteID, userID, extra = {}) => ({ websiteID: site, inviteID, userID, email, ...extra });
   const admin = async uid => (await db.ref('admins/' + site + '/' + uid).get()).val();
   const invitation = async id => (await db.ref('invitedAdmins/' + site + '/' + id).get()).val();
   try {
      await seed('race');
      const race = await Promise.allSettled([accept(args('race', 'userA')), accept(args('race', 'userB'))]);
      assert.equal(race.filter(x => x.status === 'fulfilled').length, 1);
      const winner = (await invitation('race')).claimedByUserID;
      assert.equal((await invitation('race')).accepted, true);
      assert.ok(await admin(winner));
      assert.equal(await admin(winner === 'userA' ? 'userB' : 'userA'), null);
      await accept(args('race', winner));

      await seed('retry');
      interruptFinalization = true;
      await assert.rejects(accept(args('retry', 'retryUser')));
      assert.equal((await admin('retryUser')).active, true);
      assert.equal((await invitation('retry')).accepted, false);
      interruptFinalization = false;
      await assert.rejects(accept(args('retry', 'otherUser')));
      await accept(args('retry', 'retryUser'));
      assert.equal((await invitation('retry')).accepted, true);

      await db.ref('admins/' + site + '/retryUser/active').set(false);
      await assert.rejects(accept(args('retry', 'retryUser')));
      assert.equal((await admin('retryUser')).active, false);

      await seed('removed');
      interruptFinalization = true;
      await assert.rejects(accept(args('removed', 'removedUser')));
      interruptFinalization = false;
      assert.equal((await admin('removedUser')).active, true);
      await db.ref('admins/' + site + '/removedUser').remove();
      await assert.rejects(accept(args('removed', 'removedUser')));
      assert.equal(await admin('removedUser'), null);

      await seed('interruptedGrant');
      interruptGrant = true;
      await assert.rejects(accept(args('interruptedGrant', 'interruptedUser')));
      interruptGrant = false;
      assert.equal((await invitation('interruptedGrant')).claimedByUserID, 'interruptedUser');
      await assert.rejects(accept(args('interruptedGrant', 'interruptedUser')));
      assert.equal(await admin('interruptedUser'), null);

      await seed('expired', { invitedAt: new Date(Date.now() - 25 * 3600 * 1000).toISOString() });
      await assert.rejects(accept(args('expired', 'expiredUser')));
      assert.equal(await admin('expiredUser'), null);
      await seed('email');
      await assert.rejects(accept(args('email', 'wrongUser', { email: 'wrong@example.invalid' })));
      assert.equal(await admin('wrongUser'), null);
      assert.equal((await invitation('email')).claimedByUserID, undefined);

      await seed('existing');
      await db.ref('admins/' + site + '/existingUser').set({ id: 'existingUser', active: true, role: 'superuser', inviteID: 'old', email });
      await assert.rejects(accept(args('existing', 'existingUser')));
      assert.equal((await admin('existingUser')).role, 'superuser');
      assert.equal((await invitation('existing')).accepted, false);
   } finally {
      await db.ref('admins/' + site).remove();
      await db.ref('invitedAdmins/' + site).remove();
      delete require.cache[settingsPath];
      await deleteApp(app);
   }
});
