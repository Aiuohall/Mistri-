#requires -Version 7.4
# Run from any directory after installing the repository dependencies.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$sourceDb = 'mistri_phase9_test_restore'
$restoredDb = 'mistri_restored'
$previousPassword = $env:POSTGRES_PASSWORD
$previousTestUrl = $env:MISTRI_PHASE9_TEST_DATABASE_URL
$container = $null

# Only synthetic fixture data lives in these tables. Compare every row in each
# selected table, including IDs, foreign keys, timestamps and monetary amounts.
$tables = 'typeorm_migrations', 'users', 'mechanics', 'vehicles', 'service_requests',
    'wallets', 'wallet_entries', 'operations_audit'
function Get-DatabaseSnapshot([string]$database) {
    $queries = foreach ($table in $tables) {
        "SELECT '$table', count(*), md5(string_agg(to_jsonb(r)::text, E'\n' ORDER BY to_jsonb(r)::text)) FROM $table r"
    }
    $sql = ($queries -join ' UNION ALL ') + ' ORDER BY 1'
    docker exec $container psql -XAt -v ON_ERROR_STOP=1 -U postgres -d $database -c $sql
}

Push-Location (Join-Path $PSScriptRoot '..')
try {
    $env:POSTGRES_PASSWORD = [guid]::NewGuid().ToString('N')
    $container = docker run --detach --rm --publish 127.0.0.1::5432 --env POSTGRES_PASSWORD `
        --env "POSTGRES_DB=$sourceDb" --tmpfs /var/lib/postgresql/data postgis/postgis:16-3.4
    $binding = docker port $container 5432/tcp
    if ($binding -notmatch '^127\.0\.0\.1:(\d+)$') { throw 'Expected a loopback-only database port.' }
    $env:MISTRI_PHASE9_TEST_DATABASE_URL = "postgresql://postgres:$($env:POSTGRES_PASSWORD)@127.0.0.1:$($Matches[1])/$sourceDb"

    $deadline = [datetime]::UtcNow.AddMinutes(2)
    do {
        # During init the image uses a Unix socket. TCP becomes available after init.
        $dbState = docker exec $container sh -c 'pg_isready -q -h 127.0.0.1 && echo ready || echo waiting'
        if ($dbState -eq 'ready') { break }
        if ([datetime]::UtcNow -ge $deadline) { throw 'PostgreSQL startup timed out.' }
        Start-Sleep -Seconds 1
    } while ($true)

    npm run test --workspace=backend -- operations.integration --testTimeout=30000
    if ($LASTEXITCODE -ne 0) { throw 'Phase 9 integration tests failed.' }
    $before = @(Get-DatabaseSnapshot $sourceDb)
    if ($before.Count -ne $tables.Count -or ($before -match '\|0\|')) {
        throw 'The source is missing expected fixture data.'
    }

    docker exec $container pg_dump -U postgres -Fc -f /tmp/mistri.dump $sourceDb
    docker exec $container createdb -U postgres --template=template0 $restoredDb
    $timer = [Diagnostics.Stopwatch]::StartNew()
    docker exec $container pg_restore -U postgres --exit-on-error --single-transaction -d $restoredDb /tmp/mistri.dump
    $timer.Stop()

    $after = @(Get-DatabaseSnapshot $restoredDb)
    if (Compare-Object $before $after) { throw 'Restored rows differ from the source.' }
    docker exec $container psql -XAt -v ON_ERROR_STOP=1 -U postgres -d $restoredDb -c 'SELECT PostGIS_Version()'
    foreach ($row in $after) {
        $table, $count, $digest = $row.Split('|')
        Write-Output "$table verified ($count rows)"
    }
    Write-Output "Restore and comparison passed. pg_restore took $($timer.ElapsedMilliseconds) ms."
}
finally {
    $env:MISTRI_PHASE9_TEST_DATABASE_URL = $previousTestUrl
    $env:POSTGRES_PASSWORD = $previousPassword
    Pop-Location
    if ($container) { docker stop $container | Out-Null }
}
