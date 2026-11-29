import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const project = 'demo-eventlandingpages-ci';
const database = 'http://127.0.0.1:9000';
const auth = 'http://127.0.0.1:9099';

async function user(name, verified = true) {
   const response = await fetch(auth + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: name + '@example.invalid', password: 'test-password-123', returnSecureToken: true }),
   });
   assert.equal(response.status, 200);
   const account = await response.json();
   if (!verified) return account;
   const post = (route, payload) => fetch(auth + '/identitytoolkit.googleapis.com/v1/accounts:' + route + '?key=demo-key', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
   });
   assert.equal((await post('sendOobCode', { requestType: 'VERIFY_EMAIL', idToken: account.idToken })).status, 200);
   const codesResponse = await fetch(auth + '/emulator/v1/projects/' + project + '/oobCodes');
   assert.equal(codesResponse.status, 200);
   const code = (await codesResponse.json()).oobCodes.find(entry => entry.email === name + '@example.invalid' && entry.requestType === 'VERIFY_EMAIL');
   assert.ok(code?.oobCode);
   assert.equal((await post('update', { oobCode: code.oobCode })).status, 200);
   const signedIn = await post('signInWithPassword', { email: name + '@example.invalid', password: 'test-password-123', returnSecureToken: true });
   assert.equal(signedIn.status, 200);
   return signedIn.json();
}

async function db(path, method = 'GET', data, token) {
   const url = new URL(database + '/' + path + '.json');
   url.searchParams.set('ns', project);
   if (token && token !== 'owner') url.searchParams.set('auth', token);
   return fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token === 'owner' ? { Authorization: 'Bearer owner' } : {}) },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
   });
}

test('public event reads, tenant-scoped writes and trusted provisioning', async () => {
   // Explicitly load the checked-in rules into this exact disposable namespace.
   // Some CLI versions start the default-rtdb namespace rather than this one.
   const rules = JSON.parse(readFileSync(new URL('../database.rules.json', import.meta.url), 'utf8'));
   const config = JSON.parse(readFileSync(new URL('../firebase.json', import.meta.url), 'utf8'));
   assert.equal(config.database.rules, 'database.rules.json');
   const loaded = await db('.settings/rules', 'PUT', rules, 'owner');
   assert.equal(loaded.status, 200, 'load exact repository rules into demo namespace');
   const editor = await user('editor');
   const outsider = await user('outsider');
   const inactive = await user('inactive');
   const unverified = await user('unverified', false);
   const site = { title: 'Synthetic event' };
   const seed = {
      websites: { siteA: site, siteB: site },
      websiteIds: { siteA: { websiteHostName: 'example.invalid', websiteID: 'siteA' } },
      admins: { siteA: {
         [editor.localId]: { role: 'admin', active: true },
         [inactive.localId]: { role: 'admin', active: false },
         [unverified.localId]: { role: 'admin', active: true },
      }},
      invitedAdmins: { siteA: { testInvite: { email: 'invite@example.invalid' } } },
   };
   assert.equal((await db('', 'PUT', seed, 'owner')).status, 200);
   assert.equal((await db('websites/siteA')).status, 200);
   assert.equal((await db('websiteIds')).status, 200);
   for (const [label, token] of [['anonymous', undefined], ['outsider', outsider.idToken], ['inactive', inactive.idToken], ['unverified active admin', unverified.idToken]]) {
      assert.equal((await db('websites/siteA/title', 'PUT', 'changed', token)).status, 401, label);
   }
   assert.equal((await db('websites/siteA/title', 'PUT', 'editor change', editor.idToken)).status, 200);
   assert.equal((await db('websites/siteB/title', 'PUT', 'changed', editor.idToken)).status, 401);
   assert.equal((await db('websiteIds/newSite', 'PUT', { websiteID: 'newSite' }, editor.idToken)).status, 401);
   assert.equal((await db('admins/siteA/' + editor.localId + '/role', 'PUT', 'superuser', editor.idToken)).status, 401);
   assert.equal((await db('admins/siteA/' + editor.localId, 'GET', undefined, editor.idToken)).status, 200);
   assert.equal((await db('admins/siteA/' + inactive.localId, 'GET', undefined, editor.idToken)).status, 401);
   assert.equal((await db('invitedAdmins/siteA/testInvite', 'GET', undefined, editor.idToken)).status, 401);
});
