# Mistri Pilot Operations & Launch Runbook

This runbook defines the operational procedures, recovery drills, alert thresholds, and Go/No-Go checklist for opening the Mistri pilot in Dhaka.

## 1. Pilot Scope & Rules

| Area                   | Pilot Default                                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------------ |
| Launch zones           | Mohammadpur, Dhanmondi, Kuril (Dhaka)                                                                  |
| Initial cohort         | 10–15 verified mechanics, 30–50 invited customers                                                      |
| Commission rate        | 10% (`1000` bps; allowed range `1000`–`1500` bps) paid by mechanic                                     |
| Customer pricing       | Cash paid directly to mechanic; zero customer surcharge                                                |
| Wallet top-up matching | Finance staff matches every bKash reference + amount against provider statement daily before approving |
| Review automation      | 1–3★ reviews auto-open a Support Operations alert; 4–5★ reviews auto-clear                             |
| Cancelled job review   | Support calls the customer and mechanic about each flagged cancellation, then records the outcome      |
| Dispute & refund rule  | Support opens/resolves disputes; Finance issues full commission refunds once with a written reason     |

## 2. Staff Accounts, Password Recovery & Revocation

### One-time Supabase setup for password recovery

1. In **Supabase → Authentication → URL Configuration**, add your Vercel Admin reset URL to **Redirect URLs**:
   ```text
   https://<your-vercel-admin-domain>/reset-password
   ```
2. Keep **Email** enabled under **Authentication → Providers**. For pilot scale beyond Supabase's built-in email rate limit (2 emails/hour on Free tier), configure Custom SMTP under **Project Settings → Authentication → SMTP Settings**.

### Self-service password recovery

- **Staff console:** Click **`Forgot password?`** on the Staff sign-in screen → enter the staff email → open the email recovery link → set a new password (8–128 characters) on `/reset-password` → sign in with the new password.
- **Mobile app (customer/mechanic):** Enter the account email on the sign-in screen → tap **`Forgot password?`** (`পাসওয়ার্ড ভুলে গেছেন?`) → follow the email reset link.

### Emergency staff access revocation

To remove a staff member's access immediately without waiting for their JWT to expire:

- Via SQL Editor on the target database:
  ```sql
  UPDATE public.users SET staff_scopes = '{}', updated_at = NOW() WHERE lower(email) = 'staff@example.com';
  ```
- Or locally via CLI:
  ```powershell
  npm run db:set-role --workspace=backend -- staff@example.com admin none
  ```

Every admin queue, decision, and audit download checks current database permissions on each request, so revoking `staff_scopes` blocks access immediately.

## 3. Monitoring, Backups & Pause Thresholds

- **Automated health & Supabase keep-alive:** [`.github/workflows/keep-alive.yml`](../.github/workflows/keep-alive.yml) checks `/health` and `/health/ready` every 6 hours (keeping Supabase Free from auto-pausing). Before opening to live pilot users, upgrade the Render API from Free to an always-on instance so WebSockets and the push notification outbox never sleep.
- **Automated weekly backup-restore drill:** Add the `STAGING_DATABASE_URL` secret in GitHub (**Settings → Secrets and variables → Actions**) to activate [`.github/workflows/backup-check.yml`](../.github/workflows/backup-check.yml). It dumps the `public` schema, restores it into a clean PostgreSQL 17/PostGIS container, matching Supabase's server version, verifies migrations, and checks for zero wallet reconciliation discrepancies. Without the secret the workflow still finishes green but skips the drill; check the run summary for **Weekly backup restore check passed**.
- **Manual staging restore & rollback rehearsal:** Run [`scripts/rehearse-staging-restore.ps1`](../scripts/rehearse-staging-restore.ps1) locally with `$env:STAGING_DATABASE_URL` set.

### Changing the Supabase database password

Render does not pick up a new database password by itself. The API applies migrations before it starts, so an old password keeps it from booting: `/health` times out and the Render logs show `password authentication failed for user "postgres"` (`28P01`).

1. Reset the password in the Supabase dashboard's database settings.
2. Update `DATABASE_URL` in **Render → Service → Environment** with the new Session pooler URI. URL-encode special characters in the password. Save and redeploy.
3. Update the `STAGING_DATABASE_URL` GitHub Actions secret if it is configured.
4. Confirm `/health` and `/health/ready` both return HTTP `200`, then run the **Health and Supabase Keep-Alive** workflow manually.

### Pause / Expand Thresholds

- **Pause pilot onboarding immediately if:**
  - Wallet reconciliation (`GET /operations/wallets/reconciliation`) reports **any** discrepancy (`> 0`).
  - `/health/ready` fails for > 5 minutes or sustained HTTP 5xx error rate exceeds 2%.
  - An unresolved safety incident or severe service dispute occurs.
- **Expand pilot cohort when:**
  - At least 15–20 completed jobs succeed end-to-end with zero wallet discrepancies, timely Support handling of any 1–3★ alerts, and reliable native push/GPS delivery.

## 4. API Rollback Procedure

1. Identify the last known good deploy in **Render → Service → Deploys**.
2. Confirm no breaking forward-only schema drop occurred (all Mistri migrations through Phase 10 are additive and compatible with the immediately preceding release).
3. Click **Rollback to this deploy** in Render (or revert the merge commit on `main`).
4. Confirm both `GET /health` and `GET /health/ready` return HTTP `200` (`database: "ok"`).
5. Record the incident time, commit SHA, rollback duration, and operator name in the release log.

## 5. Pilot Go / No-Go Checklist

- [ ] Remove `,http://localhost:8081` from Render `CORS_ORIGINS` (keep only exact HTTPS production origins).
- [ ] Add `https://<your-admin-domain>/reset-password` to Supabase **Authentication → URL Configuration → Redirect URLs** and test one real recovery email end-to-end.
- [ ] Add `STAGING_DATABASE_URL` secret in GitHub Actions and run **Weekly Backup Restore Check** once manually to verify green restore + zero discrepancies.
- [ ] Complete the two-device physical phone walkthrough (native maps, GPS denial/retry, background location, push notification tap, English & Bangla).
- [ ] Provision a dedicated **production** Supabase project (PostGIS + `uuid-ossp`, Data API disabled, Custom SMTP configured) and an always-on Render API instance before inviting real customers.
- [ ] Assign named owners for **Verification**, **Support**, **Finance**, and **On-Call Rollback**.
