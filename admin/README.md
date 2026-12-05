# Mistri admin panel

The Next.js console lets staff review mechanics, oversee service requests, resolve disputes, moderate reported reviews and confirm sandbox top-ups. The NestJS API authorizes each action with the user's current permissions.

## Local setup

1. Install dependencies from the repository root with `npm install`. Configure the backend for your development Supabase project and PostGIS database, then run `npm run db:migrate --workspace=backend` and `npm run dev:backend`.
2. Copy `admin/.env.example` to `admin/.env.local`. Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` for the same project as the API. Set `MISTRI_API_URL` to the API address reachable from the Next.js server.
3. Sign in once with the intended test account and call `GET /auth/me` to create its user record. From the repository root, assign the staff role and the required permissions. For example, `npm run db:set-role --workspace=backend -- staff@example.com admin verification,support`. This command replaces the account's permission list. Use `admin none` to revoke every queue permission. Existing Phase 8 admins receive finance access during migration.
4. Run `npm run dev --workspace=admin` and open `http://localhost:3001`. Sign in with the staff account's email and password. Sign in again when the session expires.

| Permission   | Staff workflow                                                                                                                                                                                                                               |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Verification | Verify or reject a new profile, review a legacy profile, suspend a mechanic or restore eligibility. Suspension takes the mechanic offline and clears their saved position.                                                                   |
| Support      | Filter service requests, open and resolve disputes, report a published review and hide it or dismiss the report.                                                                                                                             |
| Finance      | Match a pending manual top-up with a synthetic provider statement, record an approval or rejection, and inspect the decision history. Enable the [Phase 8 wallet sandbox](../docs/PHASE_8_SPEC.md) on the development API for this workflow. |

Each permission also grants access to its audit history. Staff can download the entries displayed on a page as JSON. The API checks current access again at download time. If a decision cannot be confirmed, refresh its queue and inspect the audit history before resubmitting.

## Acceptance checks

Run `npm run build --workspace=admin` for the production build and type check. Set `MISTRI_PHASE9_TEST_DATABASE_URL` to a dedicated PostGIS database on `127.0.0.1` named `mistri_phase9_test_*`. Then run `npm run test --workspace=backend -- operations.integration`. This suite runs migrations and retains synthetic audit records.

For a staging walkthrough, use separate verification, support and finance accounts. Check their visible queues, make a decision with each account, download the audit page as PDF (or JSON) and compare it with the screen, and verify sign-out.

## Staff password recovery

Add `https://<your-admin-domain>/reset-password` to **Supabase → Authentication → URL Configuration → Redirect URLs** (set `MISTRI_ADMIN_URL` if using a custom domain outside `*.vercel.app`). Staff can then use **`Forgot password?`** on the sign-in screen to receive a recovery email and set a new password on `/reset-password`. See [docs/PILOT_RUNBOOK.md](../docs/PILOT_RUNBOOK.md) for emergency permission revocation and SMTP limits.
