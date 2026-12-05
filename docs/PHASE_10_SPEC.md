# Phase 10 staging and pilot readiness

The release candidate starts at Phase 9 commit `de50104`. Record the Git revision, migration, API and mobile build IDs, environment, expected result and observed result for each staging rehearsal.

## Local database restore

From the repository root, with dependencies installed, Docker running and PowerShell 7.4 or later, run:

```powershell
.\scripts\rehearse-restore.ps1
```

The script starts PostgreSQL 16 with PostGIS in a disposable container on a random loopback port. The Phase 9 integration suite applies the migrations and creates synthetic jobs, wallet entries and audit records. The script dumps the database, restores the archive into an empty second database, checks PostGIS and compares the row counts and contents of eight tables. An empty fixture table, a failed restore or a difference fails the run. The container holds the archive and both databases and is removed when the script exits.

The reported duration measures the restore command on this fixture. Measure recovery time again with a representative staging backup, including retrieval, access restoration and application checks.

## Remaining release checks

- **Build and staging.** Run clean-install PR checks with PostGIS integration tests. Verify hosting support for WebSockets and background work, limits and backup access. Configure separate staging identity, database, API, admin URL and mobile builds. Apply migrations, deploy the API and worker, then the clients. Check API liveness and database readiness separately.
- **Staff access.** On staging, use separate verification, support and finance accounts. Exercise decisions, audit export, sign-out and account recovery using the [staff walkthrough](../admin/README.md).
- **Two-device job.** With a customer and mechanic, check native maps, permission denial, background location, notification delivery and opening the correct job. Complete the quote, cash confirmation and reconciliation in English and Bangla. Record provider-statement verification separately from the [sandbox settlement checks](PHASE_8_SPEC.md).
- **Release recovery.** Restore a staging backup to an isolated target, verify migration history and wallet reconciliation, then run the compatible previous API against the restored schema. Record recovery time and the operator responsible for rollback.
- **Pilot decision.** Agree on cohort size, commission and dispute rules, alert owners and thresholds for pausing or expanding. Review observed request errors, queue age, notification failures and wallet discrepancies before opening the pilot.
