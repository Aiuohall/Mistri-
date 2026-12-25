# Mistri delivery progress

## Current phase

**Phase 10 is in progress (started 2026-12-05). Local database restore passed, staging API (Render) + admin console (Vercel) are live on `c1cb89c`, and role-scoped staging staff sign-in and audit export passed.** Staging staff write decisions and account recovery, the signed-in native-device walkthrough, staging backup restore/rollback, and live-provider verification remain pending.

### Completed

- Created the npm-workspaces monorepo folders: `backend`, `mobile`, `admin`, `docs`,
  and `docker`.
- Added a Postgres 16 + PostGIS 3.4 Docker Compose service with a health check,
  persistent named volume, and automatic PostGIS initialization.
- Added the NestJS API foundation with environment validation, strict global request
  validation, CORS configuration, Swagger at `/docs`, and `GET /health`.
- Added a TypeORM-based `db:check` command that confirms a local PostGIS connection.
- Added root/backend formatting, linting, build, and health-unit-test configuration.
- Added `.env.example` templates and READMEs for every current folder.
- Installed the npm dependency tree and committed its exact resolved versions to
  `package-lock.json`.
- Verified formatting, linting, the health unit test, and the production backend build.
- Started Docker Desktop, downloaded the PostGIS image, and verified the container is
  healthy on host port `5433`.
- Verified `GET /health` returns HTTP 200, Swagger is available at `/docs`, and the
  TypeORM probe reports PostGIS 3.4.

### Phase 2 completed locally

- Added a versioned `users` table migration with `customer`, `mechanic`, and `admin`
  roles, plus user email and phone profile fields.
- Connected the NestJS API to TypeORM and applied the migration to local Postgres.
- Added Supabase JWT verification through its public JWKS endpoint and bearer-token
  guard protection for `GET /auth/me`.
- Added server-side role authorization with an admin-only example endpoint. Clients
  cannot self-assign roles; newly verified users default to `customer`.
- Added unit tests for bearer-token enforcement, JWT audience/signature validation, and
  customer rejection on an admin-only route.
- Added [SUPABASE_SETUP.md](SUPABASE_SETUP.md) with exact free-tier project, email, and
  Google OAuth setup instructions.

### External configuration still required

- Create the Supabase project and configure `backend/.env` with its database connection
  URL and project URL.
- Enable the Email and Google auth providers in your own Supabase/Google accounts. These
  provider accounts and secrets cannot be created or handled by the codebase.

### Phase 3 completed locally

- Added a versioned `mechanics` migration with a one-to-one user profile, online status,
  service types, and a latest-location-only PostGIS geography point.
- Added protected mechanic profile, online/offline, and location-update endpoints. Going
  offline clears the saved location; updates require at least 15 seconds and 50 metres of
  movement.
- Added `GET /mechanics/nearby`, which only returns online mechanics with a current
  location, searches with `ST_DWithin`, and orders results by spatial distance.
- Added unit coverage for profile creation, presence and location privacy, location-update
  constraints, and nearby result mapping.

### Phase 4 completed locally

- Added customer-owned vehicles with validated create, list, read, and update endpoints.
- Added vehicle and service-request migrations, including a geospatial pickup point and indexes
  for customer, mechanic, and open-request lookup patterns.
- Added protected customer request creation and listing; requests may only use a vehicle owned by
  the signed-in customer.
- Added an atomic online-mechanic acceptance flow and server-owned mechanic transitions:
  `open → assigned → en_route → arrived → in_progress → completed`.
- Added customer-only cancellation while a request is still open and cash-payment confirmation
  after completion (`completed → paid`).
- Kept pickup coordinates and vehicle registration details visible only to the request customer
  and assigned mechanic. Mechanics browsing open work receive a privacy-safe summary.
- Added unit coverage for vehicle ownership, request ownership, online acceptance, lifecycle
  transitions, cash payment confirmation, and pickup-detail privacy.

### Phase 5 delivered locally

- Added the Expo SDK 58 workspace with Expo Router, mobile lint/tests/typecheck,
  production web export, and public environment-variable template.
- Added typed English/Bangla translation keys, device-language selection, English
  fallback, an in-app toggle, and accessible loading/error controls.
- Added email/password sign-in and account creation behind validated public
  configuration, native SecureStore session persistence, foreground token refresh,
  bearer-token API requests, session expiry recovery, and customer role gating.
  Web sessions remain in memory and require sign-in after reload.
- Added customer vehicle listing/creation, owned-vehicle selection, service input
  validation, explicit foreground pickup acquisition, and request submission.
  Leaving the request form discards coordinates and invalidates pending acquisition.
- Added request status and private expanded details, explicit refresh, and confirmed
  cancellation/payment actions restricted to the API-supported statuses.
- Added regression coverage for HTTP/auth boundaries, malformed responses, oversized
  secure sessions, location races/denial, form limits, and request-detail privacy.
- Expo native configuration introspection confirms foreground location only, without
  background or foreground-service location permissions or unused iOS Always/motion
  declarations.
- The customer sections use local navigation within one Expo Router route. Request
  deep links, Google OAuth, maps, push notifications, and mechanic UI remain deferred.
- Final checks passed: 30 backend tests, 39 mobile tests, root lint and formatting,
  mobile typecheck, and production web export. Isolated Edge checks confirmed the
  English/Bangla setup flow, no console errors, and no overflow at 320px and 390px.
- Reconciled React and React DOM to Expo-compatible version 19.3.0 and updated the
  dependency lockfile.

### Phase 5 external acceptance checks

- Supply the Supabase public values and a reachable API configured for that project;
  enable email authentication and verify account confirmation, sign-in, and sign-out.
- Walk through vehicles, permission denial/retry, request creation, refreshed status,
  and customer actions against the live API in English and Bangla.
- Verify native SecureStore restoration and the actual foreground-permission prompt
  on a physical device. Web export and mocked component tests cannot establish these.
- Follow [mobile/README.md](../mobile/README.md) for setup and the device checklist.

### Phase 6 delivered locally

- Added 15-minute stale-location expiry to `MechanicsService.findNearby`, aligned the
  `POST /service-requests/:requestId/cancel` Swagger summary with the open-only rule, and
  added the local `npm run db:set-role --workspace=backend -- <email> <role>` helper for
  controlled test role provisioning.
- Installed SDK 58 compatible `react-native-maps` and `expo-task-manager` and enabled
  native background location + Android foreground service in `mobile/app.json`.
- Extended `mobile/src/api.ts` with explicit `PUT`/`PATCH` support and runtime guards for
  mechanic profiles, nearby mechanics, location updates, and privacy-safe available jobs.
- Added the swappable `MapProvider` (`mobile/src/map/map-provider.native.tsx` using
  `react-native-maps` and `mobile/src/map/map-provider.tsx` web/list fallback).
- Added customer **Nearby mechanics** discovery (`GET /mechanics/nearby`) with map search
  area and distance-only mechanic cards.
- Added the bilingual mechanic workflow (`mobile/src/mechanic.tsx`,
  `mobile/src/mechanic-location.ts`): profile setup/editing, online/offline toggle,
  foreground and background location tracking (15 s / 50 m policy; stopped before going
  offline or signing out), available-job acceptance with `409` conflict recovery, and
  assigned-job private pickup map + confirmed lifecycle transitions.
- Updated `mobile/src/account.tsx` to route verified `customer` and `mechanic` accounts
  separately while keeping `admin`/unknown roles blocked.
- Review fixes keep assigned jobs accessible while offline, bind API calls and background
  tracking to their initiating account, and prevent ambiguous email matches in role provisioning.
- Local checks passed: 30 backend and 47 mobile tests, lint, formatting, mobile typecheck,
  backend build, and mobile web export. Android map key injection was verified with a dummy
  value. Live map rendering, background tracking, and a two-account job remain device checks.

### Phase 7 implemented locally

- Added authenticated job invalidations and a PostgreSQL outbox. Job state and its
  event commit together. The app reloads authorized state on events and reconnect.
- Added opt-in Expo notifications with queued retries and ticket/receipt handling.
- Added private, retry-safe chat with reporting and read-only completed conversations.
- Added one review per eligible customer job and rating aggregates in mechanic discovery.
- Verified 38 backend tests, including five on an isolated PostgreSQL/PostGIS database,
  and 50 mobile tests. Lint, formatting, mobile typecheck, backend build, and web export passed.
- See [the Phase 7 notes](PHASE_7_SPEC.md) for migration, credential setup, and device checks.
- On 2026-11-28 the local verification passed again: 33 backend unit tests, five
  PostGIS integration tests, 50 mobile tests, lint, formatting, mobile typecheck,
  backend build, and web export. The development database had no pending migrations.
  Supabase Auth settings and the API health endpoint on the development machine's
  LAN address both returned HTTP 200. The signed-in two-device job walkthrough,
  including background push delivery and opening the job from a notification, remains pending.

### Phase 8 verified locally

- Applied both Phase 8 migrations to the local Docker development database. The top-up migration
  preserves submitted transfer details and allows one decision per submission. Regression tests
  cover approved and rejected transfers, deletion attempts and retries.
- Exercised the built API over loopback with signed customer, mechanic and admin test sessions.
  An unfunded job could not start. An expired session received HTTP 401 on top-up approval and
  a customer received HTTP 403. Approval funded a ৳10 hold for a ৳100 cash job.
- Retrying completion produced one commission debit. The customer confirmed cash, the admin
  reversed the fee, and wallet reconciliation returned zero discrepancies.
- Passed all 45 backend tests, including six Phase 8 and five Phase 7 PostGIS integration tests,
  and all 54 mobile tests. Lint, formatting, backend build, mobile typecheck and web export passed.
- The [Phase 8 acceptance notes](PHASE_8_SPEC.md) cover the bilingual device walkthrough,
  pilot commission and dispute decisions, and operator verification against a provider statement.

### Phase 9 staff console

- The Next.js console provides permission-specific queues for mechanic verification, service requests, disputes, reported reviews and manual wallet top-ups. NestJS checks current staff permissions when serving a queue, recording a decision or exporting audit records.
- Audit downloads use the immutable IDs shown on the page. New activity can appear in the live history while the download still contains the selected entries.
- Local verification passed all 49 backend tests, including the Phase 7–9 PostGIS suites, and all 54 mobile tests. The suites ran sequentially with a 30-second timeout after concurrent builds and tests exceeded the five-second default. The backend and admin production builds, mobile type check, mobile web export and workspace lint also passed.
- An HTTP smoke test of the built Next.js console used a synthetic staff session and loopback API fixture. It verified the sign-in screen, support-only navigation, JSON download contents and refusal of downloads after access was revoked.
- The [staff console guide](../admin/README.md) covers local setup, permission assignment, database tests and the staging walkthrough.

### Phase 10 recovery rehearsal and staging deploy

- Rehearsed against the Phase 9 application revision `de50104` in a disposable PostgreSQL 16/PostGIS 3.4 container. All four staff API integration tests passed and populated synthetic records.
- Restored the archive into an empty database. All rows matched across eight checked tables, including eight migrations, one service request, one wallet entry and 15 staff audit entries. PostGIS responded after restore. The restore command took 3.36 seconds on this fixture.
- Deployed staging API (`https://mistri-api-staging.onrender.com`) on Render Free from `main` (`c1cb89c`) against a dedicated Supabase staging project (PostGIS + `uuid-ossp` enabled, Data API disabled, IPv4 Session pooler). All eight migrations applied cleanly through `AddOperations1763670000000` and `GET /health` returned HTTP 200 (`status: ok`, `service: mistri-api`).
- Connected the Vercel staging admin console (`admin/`) to staging Supabase Auth and the Render API. Verified separate `verification`, `support`, and `finance` staff accounts sign in with role-isolated queues, immutable `read.audit` entries, JSON audit download, production sandbox blocking on `Wallet top-ups`, and clean sign-out.
- Verified end-to-end staging job + staff operations workflow against Render (`https://mistri-api-staging.onrender.com`) and Vercel Admin: mechanic verification gating & approval, full customer→mechanic lifecycle (`open` through `paid`), two-way chat + read-only lock, 5-star review, support dispute open/resolve, review report moderation, and audit export.
- Implemented the three pre-pilot improvements requested during staging testing: automated review triage (1–3★ auto-flags `operations_cases` + Operations alert banner via `GET /operations/alerts`; 4–5★ auto-clears without closing manual disputes), zero-dependency multi-page PDF audit export (`mistri-audit-<scope>.pdf` with readable action labels and Dhaka times, keeping `?format=json` optional), and bilingual **Job history** (`কাজের ইতিহাস`) tabs for both customers and mechanics. Merged in PR #10 and verified live PDF export and customer/mechanic Job history on staging.
- Completed remaining Phase 10 code and automation deliverables: self-service staff password recovery (`/?mode=forgot` + `/reset-password` in `admin/`), bilingual mobile password reset (`Forgot password?` in `mobile/`), scheduled keep-alive workflow (`.github/workflows/keep-alive.yml`), weekly backup-restore & wallet reconciliation workflow (`.github/workflows/backup-check.yml`), local staging restore/rollback script (`scripts/rehearse-staging-restore.ps1`), and the operational [Pilot Runbook](PILOT_RUNBOOK.md).
- Added a separate `GET /health/ready` PostgreSQL/PostGIS readiness endpoint (HTTP 200 when healthy, HTTP 503 on database failure) while keeping `GET /health` DB-free for process liveness, and added the clean-install GitHub Actions CI workflow (`.github/workflows/ci.yml`) with a PostGIS 16 service container running Phase 7–9 integration suites. Merged PR to `main` and verified green CI + live `/health/ready` (`database: ok`) on Render staging.
- Local verification passed Prettier, workspace lint, backend/admin/mobile TypeScript checks, 37 backend unit tests (including 4 health/readiness tests), and 54 mobile tests.
- Pinned `search_path` to `public, extensions` on the nine trigger functions flagged by the Supabase security advisor (`PinFunctionSearchPath1763740000000`), with an integration test that fails if any PL/pgSQL function in `public` is left unpinned.
- Updated the manual restore drill to PostgreSQL 17 and ran it against a disposable, freshly migrated PostgreSQL 17 database: restore, wallet reconciliation and the API readiness probe passed. It has not yet run against staging itself.
- Reworked the customer experience for app version 0.5.0. Signed-out users start on a welcome page with separate sign-in, sign-up and password reset pages. Home, My requests, a new request, nearby mechanics and vehicles are separate pages with a fixed navigation bar. Forms stay above the keyboard, and sign-up and sign-out both lead to an empty sign-in page.
- Each vehicle can have one unfinished request. Customers can cancel until the work is completed, which releases any commission hold and notifies the assigned mechanic.
- Name and phone changes wait in the **Profile changes** staff queue (support scope). Users can add a profile picture, stored as a JPEG of up to 64 KB.
- Added a public landing page at `https://mistri.aiuohall.dev` with search metadata, `robots.txt` and a sitemap. Staff and account pages stay out of search results.
- Version 0.5.0 adds native photo modules, so it needs a new app build and cannot be sent as an over-the-air update. Keyboard behaviour, the photo picker and password autofill still need a check on real phones.
- Online mechanics only see, and are only alerted about, open requests within 10 km of their last known location, nearest first. Distances are rounded up to 500 m steps so they do not reveal the exact pickup point. A mechanic with no saved location still sees and is alerted about every open request.
- Going online now starts background location sharing, and reopening the app resumes it for a mechanic who is still online. Going offline or signing out stops it. A mechanic waiting in one place checks in about every two minutes, so they stay visible in nearby searches; the API accepts a stationary update after 90 seconds. On Android, sharing uses a visible foreground service and does not ask for "Allow all the time". Tracking with the screen locked still needs a check on real phones.
- Customers give a reason when they cancel an accepted job. Cancelling after the mechanic arrives, or while the mechanic is within 200 m of the pickup point, opens a case in the **Cancelled jobs** staff queue (support scope). Staff see both phone numbers, whether the customer requested help for the same vehicle within 30 minutes, and other flags for that mechanic. A flag never charges or suspends anyone by itself.
- New customers and mechanics read role-specific Terms and Conditions, in English and Bangla, and must agree before their account is set up. The server stores the terms version and time. The text lives in `mobile/src/terms.tsx`; change `TERMS_VERSION` with every wording change. The wording has not had a legal review.
- Support staff can ban an account, lift a ban, and record, close or waive penalties under **Bans and penalties**. A ban blocks every API request, cancels unfinished jobs and stops the same phone number or ID from signing up again. Penalties are records only: no money is taken automatically.
- `CleanupService` removes staff page-view logs after 91 days, phone registrations unused for 90 days and replaced profile changes after 30 days. It never removes jobs, chats, reviews, wallet records, staff decisions, bans or penalties.
- The [Phase 10 guide](PHASE_10_SPEC.md) includes the Render/Vercel setup, deployment record, repeatable restore drill and remaining staging and pilot checks.

## Next checkpoint

Verify the staging environment and run the staff and two-device walkthroughs there. Rehearse recovery from a staging backup and API rollback before the pilot decision.

## Known issues

- Mistri uses host port `5433` because an unrelated local PostgreSQL process owns
  port `5432`. The Docker container's internal database port remains `5432`.
- Docker Desktop's command-line folder was added to the Windows user PATH. A newly
  opened terminal is needed before the `docker` command becomes available by name.
- `npm audit --omit=dev` reports three moderate advisories through TypeORM 0.3.31's
  `glob`/`minimatch` chain. The offered remediation is a breaking TypeORM 1.1 upgrade;
  do not run `npm audit fix --force`. Review that upgrade deliberately during Phase 10.
