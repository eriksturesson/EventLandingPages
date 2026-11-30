const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getDatabase } = require('firebase-admin/database');

test('browser invitation onboarding, verification, and revoked access', { timeout: 120000 }, async () => {
   const projectId = 'demo-eventlandingpages-ci';
   assert.match(process.env.FIREBASE_DATABASE_EMULATOR_HOST || '', /^(localhost|127\.0\.0\.1):9000$/);
   assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST || '', /^(localhost|127\.0\.0\.1):9099$/);
   assert.equal(process.env.PROJECT_ID, projectId);
   assert.ok(process.env.BROWSER_TEST_MODULE);
   const { chromium } = require(process.env.BROWSER_TEST_MODULE);
   const app = initializeApp({ projectId, databaseURL: 'https://' + projectId + '.firebaseio.com' }, 'browser-' + randomUUID());
   const auth = getAuth(app);
   const db = getDatabase(app);
   const site = 'browser-' + randomUUID();
   const email = randomUUID() + '@example.invalid';
   const password = 'synthetic-password-123';
   const issuer = await auth.createUser({ email: randomUUID() + '@example.invalid', password, emailVerified: true });
   let browser, vite, invited;
   const origin = 'http://localhost:3002';
   const authBase = 'http://127.0.0.1:9099';
   const api = 'http://127.0.0.1:5001/' + projectId + '/us-central1/api/';
   const jsonPost = (url, body, headers = {}) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
   try {
      await db.ref('websiteIds/' + site).set({ websiteID: site, websiteHostName: 'localhost' });
      await db.ref('websites/' + site + '/settings').set({ siteName: 'Synthetic event', siteDescription: 'Browser regression' });
      await db.ref('admins/' + site + '/' + issuer.uid).set({ id: issuer.uid, email: issuer.email, active: true, role: 'superuser' });
      const signIn = await jsonPost(authBase + '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key', { email: issuer.email, password, returnSecureToken: true });
      assert.equal(signIn.status, 200);
      const invite = await jsonPost(api + 'inviteAdmin', { email, websiteID: site, role: 'content creator' }, { Authorization: 'Bearer ' + (await signIn.json()).idToken });
      assert.equal(invite.status, 200);
      const { inviteID } = (await invite.json()).data;
      vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', 'localhost', '--port', '3002', '--strictPort'], {
         env: { ...process.env, BROWSER: 'none', VITE_NODE_ENV: 'development', VITE_FIREBASE_API_KEY: 'demo-key', VITE_FIREBASE_PROJECT_ID: projectId, VITE_FIREBASE_AUTH_DOMAIN: projectId + '.firebaseapp.com', VITE_FIREBASE_STORAGE_BUCKET: projectId + '.appspot.com', VITE_FIREBASE_MESSAGING_SENDER_ID: '123456', VITE_FIREBASE_APP_ID: '1:123456:web:synthetic' },
         stdio: 'ignore',
      });
      let ready = false;
      for (let i = 0; i < 100; i++) {
         if (vite.exitCode !== null) throw new Error('Vite exited');
         try { const res = await fetch(origin, { signal: AbortSignal.timeout(1000) }); if (res.ok) { ready = true; break; } } catch {}
         await new Promise(resolve => setTimeout(resolve, 200));
      }
      assert.ok(ready, 'Vite not ready');
      browser = await chromium.launch({ headless: true });
      const context = await browser.newContext({ serviceWorkers: 'block' });
      await context.route('**/*', route => {
         const url = new URL(route.request().url());
         return ['localhost', '127.0.0.1'].includes(url.hostname) && ['3002', '9099', '9000', '9199', '5001'].includes(url.port) ? route.continue() : route.abort();
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.name + ': ' + error.message.slice(0, 200)));
      const inviteUrl = origin + '/create-admin?' + new URLSearchParams({ id: inviteID, email });
      let accepts = 0;
      page.on('request', req => { if (req.method() === 'POST' && req.url() === api + 'createAdmin') accepts++; });
      await page.goto(inviteUrl);
      await page.getByLabel('Set Password').fill(password);
      await page.getByRole('button', { name: 'Create Admin' }).click();
      await page.getByText('Verification email sent.', { exact: false }).waitFor({ timeout: 30000 });
      invited = await auth.getUserByEmail(email);
      const role = db.ref('admins/' + site + '/' + invited.uid);
      assert.equal((await role.get()).exists(), false, 'unverified account must not be granted access');
      assert.equal(accepts, 0);
      const oob = await fetch(authBase + '/emulator/v1/projects/' + projectId + '/oobCodes');
      assert.equal(oob.status, 200);
      const codes = (await oob.json()).oobCodes;
      const code = codes.find(c => c.email === email && c.requestType === 'VERIFY_EMAIL');
      assert.ok(code?.oobCode, 'verification email code must exist in emulator');
      const verified = await jsonPost(authBase + '/identitytoolkit.googleapis.com/v1/accounts:update?key=demo-key', { oobCode: code.oobCode });
      assert.equal(verified.status, 200);
      assert.equal((await auth.getUser(invited.uid)).emailVerified, true);
      await page.getByRole('button', { name: 'Create Admin' }).click();
      await page.waitForURL('**/admin', { timeout: 30000 });
      assert.equal((await role.get()).val()?.role, 'content creator', 'server role must exist before checking UI');
      try {
         await page.getByText('Editing Homepage', { exact: true }).waitFor({ timeout: 30000 });
      } catch (error) {
         // Synthetic fixture only. Log state flags and exception type, never tokens or URL.
         console.error('Admin UI state:', { waiting: await page.getByText('Checking access.', { exact: false }).count(), login: await page.getByText('Logga in', { exact: true }).count(), root: await page.locator('#root').innerText().then(v => v.length), pageErrors: errors });
         throw error;
      }
      assert.equal(accepts, 1);
      assert.deepEqual(errors, [], 'editor must render without uncaught browser errors');
      await role.update({ active: false });
      await page.getByText('Checking access.', { exact: false }).waitFor({ timeout: 15000 });
      assert.equal(await page.getByText('Editing Homepage', { exact: true }).count(), 0);
   } finally {
      if (browser) await browser.close();
      if (vite) { vite.kill(); }
      await db.ref('admins/' + site).remove();
      await db.ref('invitedAdmins/' + site).remove();
      await db.ref('websites/' + site).remove();
      await db.ref('websiteIds/' + site).remove();
      if (!invited) { try { invited = await auth.getUserByEmail(email); } catch {} }
      await Promise.all([issuer, invited].filter(Boolean).map(u => auth.deleteUser(u.uid)));
      await deleteApp(app);
   }
});
