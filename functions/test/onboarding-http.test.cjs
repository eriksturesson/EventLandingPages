const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getDatabase } = require('firebase-admin/database');

test('real HTTP onboarding: verified invitation, active editor, least privilege and replay protection', { timeout: 60000 }, async () => {
   const projectId = 'demo-eventlandingpages-ci';
   assert.match(process.env.FIREBASE_DATABASE_EMULATOR_HOST || '', /^(localhost|127\.0\.0\.1):9000$/);
   assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST || '', /^(localhost|127\.0\.0\.1):9099$/);
   const app = initializeApp({ projectId, databaseURL: 'https://' + projectId + '.firebaseio.com' }, 'onboard-' + randomUUID());
   const auth = getAuth(app);
   const db = getDatabase(app);
   const site = 'onboard-' + randomUUID();
   const other = site + '-other';
   const base = 'http://127.0.0.1:5001/' + projectId + '/us-central1/api/';
   const password = 'synthetic-password-123';
   const users = [];
   async function create(verified) {
      const email = randomUUID() + '@example.invalid';
      const user = await auth.createUser({ email, password, emailVerified: verified });
      users.push(user.uid);
      return { email, uid: user.uid };
   }
   async function token(user) {
      const res = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key', {
         method: 'POST', headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({ email: user.email, password, returnSecureToken: true }),
      });
      assert.equal(res.status, 200);
      return (await res.json()).idToken;
   }
   function call(route, idToken, body, websiteID = site) {
      return fetch(base + route, {
         method: body === undefined ? 'GET' : 'POST',
         headers: { 'Content-Type': 'application/json', 'x-website-id': websiteID, ...(idToken ? { Authorization: 'Bearer ' + idToken } : {}) },
         ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
   }
   try {
      const issuer = await create(true);
      const invited = await create(false);
      const outsider = await create(true);
      const issuerToken = await token(issuer);
      const outsiderToken = await token(outsider);
      await db.ref('admins/' + site + '/' + issuer.uid).set({ id: issuer.uid, email: issuer.email, role: 'superuser', active: true });
      await db.ref('websiteIds/' + site).set({ websiteID: site, websiteHostName: 'onboard.example.invalid' });
      const payload = { email: invited.email, websiteID: site, role: 'content creator' };
      assert.equal((await call('inviteAdmin', undefined, payload)).status, 401);
      assert.equal((await call('inviteAdmin', 'invalid-token', payload)).status, 401);
      assert.equal((await call('inviteAdmin', outsiderToken, payload)).status, 403);
      const invite = await call('inviteAdmin', issuerToken, payload);
      assert.equal(invite.status, 200);
      const inviteID = (await invite.json()).data.inviteID;
      const accept = { email: invited.email, websiteID: site, inviteID };
      assert.equal((await call('createAdmin', await token(invited), accept)).status, 403);
      assert.equal((await call('createAdmin', outsiderToken, accept)).status, 403);
      await auth.updateUser(invited.uid, { emailVerified: true });
      const editorToken = await token(invited);
      assert.equal((await call('createAdmin', editorToken, { ...accept, websiteID: other })).status, 403);
      assert.equal((await call('createAdmin', editorToken, accept)).status, 200);
      const adminRef = db.ref('admins/' + site + '/' + invited.uid);
      const inviteRef = db.ref('invitedAdmins/' + site + '/' + inviteID);
      assert.equal((await adminRef.get()).val().role, 'content creator');
      assert.equal((await call('getAdmins', editorToken)).status, 403);
      assert.equal((await call('inviteAdmin', editorToken, payload)).status, 403);
      const listing = await call('getAdmins', issuerToken);
      assert.equal(listing.status, 200);
      const data = await listing.json();
      assert.ok(data.admins.some(admin => admin.id === invited.uid));
      assert.ok(!data.invites.some(invite => invite.inviteID === inviteID));
      assert.equal((await inviteRef.get()).val().accepted, true, 'listing is read-only and preserves consumed invitation');
      assert.equal((await call('createAdmin', editorToken, accept)).status, 200);
      await adminRef.remove();
      assert.ok([403,409].includes((await call('createAdmin', editorToken, accept)).status));
      assert.equal((await adminRef.get()).val(), null);
   } finally {
      await db.ref('admins/' + site).remove();
      await db.ref('invitedAdmins/' + site).remove();
      await db.ref('websiteIds/' + site).remove();
      await Promise.all(users.map(uid => auth.deleteUser(uid)));
      await deleteApp(app);
   }
});
