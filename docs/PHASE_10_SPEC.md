# Phase 10 staging and pilot readiness

The release candidate starts at Phase 9 commit `de50104`. Record the Git revision, migration, API and mobile build IDs, environment, expected result and observed result for each staging rehearsal.

## Create the staging API on Render

Use a dedicated Supabase staging project. Enable PostGIS and uuid-ossp, and confirm that the database user can resolve `SELECT PostGIS_Version(), uuid_generate_v4()`. Mistri uses Supabase Auth and accesses application tables through NestJS. Disable the Supabase Data API on this dedicated project to keep direct client access to those tables closed.

In the [Render dashboard](https://dashboard.render.com/), choose **New → Web Service**, connect GitHub and select `Aiuohall/Mistri-`. Use these settings for the first single-instance deployment.

| Setting              | Value                                                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Name                 | `mistri-api-staging`                                                                                                     |
| Branch               | `main` (includes Phase 9)                                                                                                |
| Runtime and instance | Node, Free                                                                                                               |
| Root directory       | Leave blank so npm can read the root workspace lockfile                                                                  |
| Build command        | `npm ci --include=dev --workspace=backend && npm run build --workspace=backend`                                          |
| Start command        | `npm exec --workspace=backend -- typeorm migration:run -d dist/database/data-source.js && npm start --workspace=backend` |
| Health check path    | `/health`                                                                                                                |

In **Environment**, set `NODE_ENV=production` and `DATABASE_SSL=true`. Enter the following values directly in Render:

- `DATABASE_URL` — the staging database's **Connect → Session pooler** URI (`*.pooler.supabase.com:5432`) with its database password filled in (URL-encode any reserved symbol in the password, e.g., `#` as `%23`, and omit `[` `]` brackets). Do not use the IPv6-only Direct connection string (`db.*.supabase.co`).
- `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` — the project URL and publishable key from the same staging project.
- `CORS_ORIGINS` — the exact HTTPS origin of the staging browser client, including the `https://` scheme and no trailing slash (for example `https://<your-admin>.vercel.app`). For an API-only first check, use `https://staging.invalid` until the browser client has a URL.

Select **Deploy Web Service**. The start command applies pending migrations before starting the API. Confirm the deploy revision and migration result in Render's logs, then open `/health` on the assigned public URL and check for `service: mistri-api` and `status: ok`. Once Phase 10 is merged to `main`, also check `/health/ready` to verify PostgreSQL and PostGIS readiness separately from process liveness (`database: ok` on HTTP 200, or HTTP 503 when the database is unreachable). Production mode disables the test wallet. Render Free instances can sleep, which interrupts background processing. Queue and notification behavior still needs a separate staging check.

## Deploy the staging admin console on Vercel

Import `Aiuohall/Mistri-` on Vercel using branch `main`, **Root Directory** `admin`, and Node.js `22.x` or later. Configure three server-side environment variables in **Settings → Environment Variables** (no `NEXT_PUBLIC_` prefix):

- `MISTRI_API_URL` — the Render staging API base URL (`https://mistri-api-staging.onrender.com`, no trailing slash).
- `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` — from the same staging Supabase project as the API.

Redeploy after saving environment variables. Open `/health` on Render first to wake a sleeping Free instance (the admin console's server fetch times out at 10 seconds), then verify the Vercel URL loads the **Staff sign-in** screen and rejects invalid credentials via Supabase Auth.

## Staging deployment record

- **Date:** 2026-12-05
- **Git revision:** `c1cb89c` (`main`, Phase 9 PR #7)
- **Database:** Dedicated Supabase staging project (`postgis` and `uuid-ossp` enabled, Data API disabled, connected via IPv4 Session pooler). All 8 migrations applied through `AddOperations1763670000000`.
- **Render API:** `https://mistri-api-staging.onrender.com` — live on Node Free instance. `GET /health` returned HTTP 200 with `{"status":"ok","service":"mistri-api","timestamp":"2026-12-05T11:10:37.858Z"}`.
- **Vercel admin:** Deployed from `admin/` on `c1cb89c`, connected to staging Supabase Auth and `https://mistri-api-staging.onrender.com`. Verified Staff sign-in screen renders and rejects invalid credentials cleanly.
- **Staging staff sign-in & end-to-end staging workflow check:** Created separate `verification`, `support`, and `finance` accounts plus `customer-staging@example.com` and `mechanic-staging@example.com` in staging Supabase Auth. Verified:
  - Role-isolated admin queues and sign-out across all 3 staff accounts, plus production sandbox blocking on `Wallet top-ups`.
  - Unverified mechanic (`Dhaka Test Garage`) blocked from going online until `verify-staging@example.com` approved them in Vercel Admin (logged in `operations_audit` and exported via `mistri-audit.json`).
  - Full customer-to-mechanic staging job lifecycle (`open → assigned → en_route → arrived → in_progress → completed → paid`), two-way job chat (read-only after completion), Bangla/English toggle, and 5-star review submission.
  - Support staff (`support-staging@example.com`) opened & resolved a dispute, reported & moderated the review, and verified all 4 decisions in Audit history + `mistri-audit.json` export.
- **Pre-pilot product improvements implemented from staging review:**
  1. **Automated review triage & ops alerts:** `EngagementService.review` now opens a review alert in `operations_cases` automatically for 1–3 star ratings and records an auto-cleared `dismissed` review entry for 4–5 star ratings (without auto-closing manually opened disputes). `GET /operations/alerts` surfaces open review/dispute/mechanic counts in an Operations alert banner and tab counters in the admin console.
  2. **Human-readable PDF audit export:** `/audit-export` now generates a clean multi-page A4 PDF (`mistri-audit-<scope>.pdf`) with readable action titles and Dhaka timestamps by default (`?format=json` remains available for machine export).
  3. **Customer & mechanic work history:** Added bilingual **Job history** (`কাজের ইতিহাস`) tabs on both customer and mechanic screens displaying completed, paid, and cancelled engagements with timestamps, mechanic/vehicle details, and read-only chat/review access.

## Local database restore

From the repository root, with dependencies installed, Docker running and PowerShell 7.4 or later, run:

```powershell
.\scripts\rehearse-restore.ps1
```

The script starts PostgreSQL 16 with PostGIS in a disposable container on a random loopback port. The Phase 9 integration suite applies the migrations and creates synthetic jobs, wallet entries and audit records. The script dumps the database, restores the archive into an empty second database, checks PostGIS and compares the row counts and contents of eight tables. An empty fixture table, a failed restore or a difference fails the run. The container holds the archive and both databases and is removed when the script exits.

The reported duration measures the restore command on this fixture. Measure recovery time again with a representative staging backup, including retrieval, access restoration and application checks.

## Remaining release checks

- **Build and staging.** Clean-install PR CI with PostGIS 16 integration tests ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)), keep-alive probe ([`.github/workflows/keep-alive.yml`](../.github/workflows/keep-alive.yml)), weekly backup-restore workflow ([`.github/workflows/backup-check.yml`](../.github/workflows/backup-check.yml)), and live `/health` + `/health/ready` (`database: ok`) are all in place and verified. Still pending: remove `,http://localhost:8081` from Render `CORS_ORIGINS` after browser tests and provision an always-on API before pilot launch.
- **Staff access & recovery.** Role-isolated staff queues, write decisions, PDF audit export, and sign-out passed on staging. Self-service staff password recovery (`/?mode=forgot` → `/reset-password`) and mobile `Forgot password?` are implemented; still pending: add `https://<your-vercel-domain>/reset-password` to Supabase **Redirect URLs** and complete one real email password-reset test.
- **Two-device job.** With two physical phones (customer and mechanic), check native maps, permission denial, background location, notification delivery and opening the correct job in English and Bangla. Record provider-statement verification separately from the [sandbox settlement checks](PHASE_8_SPEC.md).
- **Release recovery.** Add `STAGING_DATABASE_URL` to GitHub Actions secrets and run **Weekly Backup Restore Check** (or [`scripts/rehearse-staging-restore.ps1`](../scripts/rehearse-staging-restore.ps1)) to record actual staging restore time, migration count, zero wallet discrepancies, and API rollback compatibility.
- **Pilot decision.** Review and sign off the Go/No-Go checklist, cohort size, commission/dispute rules, and named alert/rollback owners in [PILOT_RUNBOOK.md](PILOT_RUNBOOK.md).
