#requires -Version 7.4
<#
.SYNOPSIS
  Rehearses restoring a real Supabase staging dump into an isolated local PostGIS container,
  checks migrations and wallet reconciliation, and probes the built NestJS API (/health & /health/ready).

.EXAMPLE
  $env:STAGING_DATABASE_URL = 'postgresql://postgres.<ref>:<url-encoded-pass>@aws-0-<region>.pooler.supabase.com:5432/postgres'
  .\scripts\rehearse-staging-restore.ps1
#>
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true

if (-not $env:STAGING_DATABASE_URL) {
    throw 'Set $env:STAGING_DATABASE_URL to your Supabase Session pooler URI before running this drill.'
}

$targetDb = 'mistri_staging_restore'
$container = $null
$apiProc = $null

Push-Location (Join-Path $PSScriptRoot '..')
try {
    $localPassword = [guid]::NewGuid().ToString('N')
    # pg_dump refuses to dump a newer server, and Supabase runs PostgreSQL 17.
    $container = docker run --detach --rm --publish 127.0.0.1::5432 `
        --env "POSTGRES_PASSWORD=$localPassword" `
        --env "POSTGRES_DB=$targetDb" `
        --tmpfs /var/lib/postgresql/data postgis/postgis:17-3.5

    $binding = docker port $container 5432/tcp
    if ($binding -notmatch '^127\.0\.0\.1:(\d+)$') {
        throw 'Expected a loopback-only database port.'
    }
    $localPort = $Matches[1]

    $deadline = [datetime]::UtcNow.AddMinutes(2)
    do {
        $dbState = docker exec $container sh -c 'pg_isready -q -h 127.0.0.1 && echo ready || echo waiting'
        if ($dbState -eq 'ready') { break }
        if ([datetime]::UtcNow -ge $deadline) { throw 'Local PostGIS container startup timed out.' }
        Start-Sleep -Seconds 1
    } while ($true)

    Write-Output 'Dumping staging public schema from STAGING_DATABASE_URL...'
    docker exec -e "STAGING_DATABASE_URL=$($env:STAGING_DATABASE_URL)" $container `
        sh -c 'pg_dump --schema=public --no-owner --no-privileges -Fc "$STAGING_DATABASE_URL" -f /tmp/staging.dump'

    # The dump recreates the public schema, so start the target without one.
    # Supabase keeps extensions in their own schema and on the default search_path.
    docker exec $container psql -XAtq -v ON_ERROR_STOP=1 -U postgres -d $targetDb `
        -c 'DROP SCHEMA public CASCADE;' `
        -c 'CREATE SCHEMA IF NOT EXISTS extensions;' `
        -c 'CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;' `
        -c 'CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;' `
        -c 'CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;' `
        -c "ALTER DATABASE $targetDb SET search_path = public, extensions;"

    $timer = [Diagnostics.Stopwatch]::StartNew()
    # Supabase dumps carry a vendor column option (pg_attver) that stock
    # PostgreSQL rejects; strip it from the restore script.
    docker exec $container pg_restore --no-owner --no-privileges -f /tmp/staging.sql /tmp/staging.dump
    docker exec $container sed -i '/ SET (pg_attver=[0-9]*);$/d' /tmp/staging.sql
    docker exec $container psql -X -q -v ON_ERROR_STOP=1 --single-transaction `
        -U postgres -d $targetDb -o /dev/null -f /tmp/staging.sql
    $timer.Stop()

    $postgis = docker exec $container psql -XAt -v ON_ERROR_STOP=1 -U postgres -d $targetDb -c 'SELECT extensions.postgis_version()'
    $migrations = docker exec $container psql -XAt -v ON_ERROR_STOP=1 -U postgres -d $targetDb -c 'SELECT count(*) FROM typeorm_migrations'
    $discrepancies = docker exec $container psql -XAt -v ON_ERROR_STOP=1 -U postgres -d $targetDb -c @"
SELECT count(*)
FROM wallets w
CROSS JOIN LATERAL (SELECT coalesce(sum(amount), 0) AS total FROM wallet_entries WHERE mechanic_id = w.mechanic_id) e
CROSS JOIN LATERAL (SELECT coalesce(sum(fee), 0) AS total FROM commission_holds WHERE mechanic_id = w.mechanic_id) h
WHERE w.balance <> e.total OR w.reserved <> h.total
"@

    if ([int]$migrations -lt 8) { throw "Expected at least 8 applied migrations, found $migrations." }
    if ([int]$discrepancies -ne 0) { throw "Wallet reconciliation found $discrepancies discrepancies." }

    Write-Output "Restore succeeded in $($timer.ElapsedMilliseconds) ms."
    Write-Output "PostGIS: $postgis"
    Write-Output "Migrations verified: $migrations"
    Write-Output "Wallet discrepancies: $discrepancies"

    if (Test-Path 'backend/dist/main.js') {
        $probePort = 3909
        $psi = [Diagnostics.ProcessStartInfo]::new('node', 'backend/dist/main.js')
        $psi.WorkingDirectory = (Get-Location).Path
        $psi.UseShellExecute = $false
        $psi.Environment['NODE_ENV'] = 'development'
        $psi.Environment['PORT'] = "$probePort"
        $psi.Environment['DATABASE_URL'] = "postgresql://postgres:$localPassword@127.0.0.1:$localPort/$targetDb"
        $psi.Environment['DATABASE_SSL'] = 'false'
        $psi.Environment['CORS_ORIGINS'] = 'http://localhost:3001'
        $psi.Environment['SUPABASE_URL'] = 'http://127.0.0.1:54321'
        $psi.Environment['ENABLE_SWAGGER'] = 'false'
        $apiProc = [Diagnostics.Process]::Start($psi)

        $apiReady = $false
        for ($i = 0; $i -lt 30; $i++) {
            Start-Sleep -Milliseconds 500
            try {
                $health = Invoke-RestMethod -Uri "http://127.0.0.1:$probePort/health" -TimeoutSec 2
                $ready = Invoke-RestMethod -Uri "http://127.0.0.1:$probePort/health/ready" -TimeoutSec 2
                if ($health.status -eq 'ok' -and $ready.database -eq 'ok') {
                    $apiReady = $true
                    break
                }
            } catch {
                # waiting for NestJS bootstrap
            }
        }
        if (-not $apiReady) { throw 'API failed to become ready against the restored staging schema.' }
        Write-Output "API compatibility check passed (/health and /health/ready returned ok on restored schema)."
    } else {
        Write-Output 'Skipped API compatibility boot check (run npm run build --workspace=backend first).'
    }
}
finally {
    if ($apiProc -and -not $apiProc.HasExited) { $apiProc.Kill($true) }
    Pop-Location
    if ($container) { docker stop $container | Out-Null }
}
