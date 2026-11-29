# EventLandingPages

Open-source React CMS for one or more event landing pages, using Firebase Hosting, Authentication, Realtime Database, Functions and Storage. Registration is handled by an external form linked from the event page.

## Development

Use Node.js 22 and npm 11 for Functions. Frontend CI also tests newer LTS lines (24 and 26); do not switch the deployed Functions runtime without explicit provider support and verification.
```sh
npm ci
npm --prefix functions ci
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

For Functions, set PROJECT_ID, DATABASE_URL and STORAGE_BUCKET (the exact same bucket as VITE_FIREBASE_STORAGE_BUCKET) in a local untracked functions/.env or the approved deployment environment. For a disposable emulator, set PROJECT_ID and VITE_FIREBASE_PROJECT_ID to the same demo project and both bucket settings to its synthetic bucket name, e.g. demo-eventlandingpages.appspot.com. Do not commit service-account credentials. Production Vite builds use the configured project, never localhost emulators.

## Provisioning and authorization

A trusted project administrator must create the initial site mapping (using the Firebase console or Admin SDK) before loading the site:

- `websiteIds/<site-id>`: websiteHostName (exact hostname), websiteID (same site ID), created (ISO timestamp).
- `admins/<site-id>/<auth-uid>`: id, email, active: true, role: superuser, and any relevant invitation metadata. Use an existing verified Firebase Auth user.
- Event content belongs under `websites/<site-id>`. Public visitors can read content; only active tenant editors with a verified email claim can change it (both direct RTDB writes and the media/admin API require verification). Only trusted server code can modify roles/invitations and site mappings. Public traffic never auto-creates tenants.

For localhost, create a separate mapping with websiteHostName localhost. Unknown hostnames display an unavailable-site message. New invitations require verified email and expire after 24 hours. Each invitation grants a role at most once. If the first grant is interrupted before the role exists, or the role is later removed, the original invitation cannot recreate it. A trusted administrator must revoke the unusable invitation and issue a fresh one; do not manually reset its claim fields. A retry may acknowledge an already existing matching active role. Treat editors as trusted to publish HTML/CSS; never store secrets in public event records.

## Public media policy

All client Storage writes and listing are denied by the checked-in storage.rules. Only individual public event media under websites/<site-id>/<item-id>/<filename> are readable; never store private material there. The Functions media API validates a verified, non-revoked Firebase identity, reads the active tenant role from RTDB for every upload/delete, checks exact path segments, and accepts only JPEG, PNG, GIF, WebP, MP4 or WebM up to 5 MiB with matching signatures. These checks are not full file decoding or malware scanning. Uploads receive unique server-generated names. Deletion is scoped to the selected tenant and exact object path. Database updates and object writes/deletes are not transactional: an interrupted update can leave an orphaned object, to be reconciled before release. Do not enable broad client writes or generate alternate Storage rules at deploy time.

## Read-only media reconciliation

Run `node tools/media-audit.mjs /private/rtdb-export.json /private/storage-paths.json` locally against an authorized, complete RTDB root export and a JSON array of object names (not URLs) from the same project's configured bucket. Take both snapshots during a quiescent maintenance window. Keep inputs and output outside the repository; never upload them to public CI or share download tokens. The tool lists referenced canonical server-generated media, paths not found in that snapshot, and noncanonical/legacy paths it ignores. It performs no network requests and never deletes anything.

`unreferencedInSnapshot` is a review list, not proof of orphanhood: external references, unusual encodings, concurrent edits, and incomplete snapshots can produce misleading results. Verify completeness, active references, object age and backup/rollback independently before any separately authorized cleanup. Legacy paths require separate manual review. Synthetic regression tests: `node --test test/media-audit.test.mjs`.

## Read-only tenant and Auth reconciliation

Before release, run `node tools/tenant-audit.mjs /private/rtdb-export.json /private/auth-export.json` against complete, authorized exports of the same confirmed project taken during a quiescent window. The Auth JSON must contain a `users` array with Firebase export fields (`localId`, `email`, `emailVerified`, and `disabled` when present). Keep the Auth export strictly private: it may contain password hashes and other sensitive data. The report includes tenant/UID paths; never upload either input or the full report to public CI, Jira or Git. Only share sanitized counts and finding codes.

The offline audit flags malformed or duplicate hostname mappings, unmapped content/roles, invalid role records, missing/mismatched/disabled/unverified active accounts, missing eligible superusers and structurally invalid invitations. Exit 1 means blockers or invalid input; review findings even on exit 0. This is not proof of snapshot completeness, real identity ownership, authorization, or migration success; an operator must verify those separately. No data is written and no network requests are made. Do not auto-repair, delete, or reactivate accounts from the report. Synthetic tests: `node --test test/tenant-audit.test.mjs`.

## Release gate (not yet production-ready)

The old automatic Firebase deployment is disabled; the release-gate workflow intentionally cannot deploy. Before re-enabling deployment, verify the end-to-end browser onboarding (including email verification and role updates), audit existing tenant roles, mappings, public media paths and legacy fixtures, reconcile orphaned objects, and agree a rollback-safe migration. Deploy the checked-in rules and Functions together with the compatible frontend; never deploy only the frontend with the old permissive rules. No production project is touched by the demo tests.

The application builds to dist/. Configure Hosting and a deliberately selected Firebase project only after passing the release gate. Review Firebase pricing, quotas, budgets and billing requirements for Functions/Storage; a no-cost Hosting tier does not imply the entire platform is free.

## Scripts

- `npm run dev` — Vite dev server on http://localhost:3002
- `npm run build` — typecheck and build the frontend to dist/
- `npm --prefix functions run build` — compile Functions
- `npm run emulators` — local Firebase emulators (after configuring the demo project)

