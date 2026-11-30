import { App, getApps, initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import dotenv from 'dotenv';

dotenv.config();

const isDev = process.env.FUNCTIONS_EMULATOR === 'true';
const projectId = process.env.PROJECT_ID;
const databaseUrl = process.env.DATABASE_URL;
const emulatorProject = process.env.GCLOUD_PROJECT || process.env.PROJECT_ID || 'demo-eventlandingpages';


if (!isDev) {
   if (!projectId) throw new Error('Missing PROJECT_ID environment variable!');
   if (!databaseUrl) throw new Error('Missing DATABASE_URL environment variable!');
}

const firebaseConfig = isDev
   ? { projectId: emulatorProject, databaseURL: 'https://' + emulatorProject + '.firebaseio.com' }
   : {
        projectId,
        credential: applicationDefault(),
        databaseURL: databaseUrl,
     };

const app: App = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];

console.log('Firebase Admin initialized with projectId:', app.options.projectId);

const db = getDatabase(app);

if (isDev) {
   db.useEmulator('localhost', 9000);
}

const auth = getAuth(app);

export { app, auth, db };
