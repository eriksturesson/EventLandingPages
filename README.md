# EventLandingPages

Open-source React CMS for one or more event landing pages, using Firebase Hosting, Authentication, Realtime Database, Functions and Storage. Registration is handled by an external form linked from the event page.

## Development

Use Node.js 22 and npm 11 (Node 22 is also the current Functions runtime).
```sh
npm install
npm --prefix functions install
npm run build
npm --prefix functions run build
```

For local development, use a disposable Firebase demo project and run the emulators with `npm run emulators -- --project demo-eventlandingpages`. Use the emulator UI at http://localhost:4000. Never import production users, credentials or content into a public test repository.

## Configuration

Copy the project's public Firebase web configuration into an untracked root `.env`:

```dotenv
VITE_FIREBASE_API_KEY=yourApiKey
VITE_FIREBASE_AUTH_DOMAIN=yourAuthDomain
VITE_FIREBASE_DATABASE_URL=yourDatabaseUrl
VITE_FIREBASE_PROJECT_ID=yourProjectId
VITE_FIREBASE_STORAGE_BUCKET=yourStorageBucket
VITE_FIREBASE_MESSAGING_SENDER_ID=yourSenderId
VITE_FIREBASE_APP_ID=yourAppId
```

For Functions, set PROJECT_ID and DATABASE_URL in a local untracked functions/.env or the approved deployment environment. Do not commit service-account credentials. Production Vite builds use the configured project, never localhost emulators.

## Provisioning and authorization

A trusted project administrator must create the initial site mapping (using the Firebase console or Admin SDK) before loading the site:

- `websiteIds/<site-id>`: websiteHostName (exact hostname), websiteID (same site ID), created (ISO timestamp).
- `admins/<site-id>/<auth-uid>`: id, email, active: true, role: superuser, and any relevant invitation metadata. Use an existing verified Firebase Auth user.
- Event content belongs under `websites/<site-id>`. Public visitors can read content; only active tenant editors can change it. Only trusted server code can modify roles/invitations and site mappings. Public traffic never auto-creates tenants.

For localhost, create a separate mapping with websiteHostName localhost. Unknown hostnames display an unavailable-site message. New invitations require verified email and expire after 24 hours. Treat editors as trusted to publish HTML/CSS; never store secrets in public event records.

## Release gate (not yet production-ready)

Before a production Firebase deployment, verify database rules and admin lifecycle against emulators; verify tenant-scoped Storage authorization, file types and size limits. Storage rules are not tracked in the current baseline: do not enable anonymous or all-authenticated-user writes. Do not deploy with insecure or missing Storage rules. Existing tenant records must be audited for valid active roles, mappings and content before migration.

The application builds to dist/. Configure Hosting and a deliberately selected Firebase project only after passing the release gate. Review Firebase pricing, quotas, budgets and billing requirements for Functions/Storage; a no-cost Hosting tier does not imply the entire platform is free.

## Scripts

- `npm run dev` — Vite dev server on http://localhost:3002
- `npm run build` — typecheck and build the frontend to dist/
- `npm --prefix functions run build` — compile Functions
- `npm run emulators` — local Firebase emulators (after configuring the demo project)

