param(
    [Parameter(Mandatory)]
    [ValidateSet('Start', 'Stop')]
    [string]$Action
)

$ErrorActionPreference = 'Stop'
$appRoot = $PSScriptRoot
$runtimeDir = Join-Path $appRoot '.runtime'
$python = Join-Path $appRoot 'venv\Scripts\python.exe'
$frontendDir = Join-Path $appRoot 'frontend'

function Test-Endpoint {
    param([Parameter(Mandatory)][string]$Uri)

    try {
        $response = Invoke-WebRequest -Uri $Uri -TimeoutSec 2 -UseBasicParsing
        return $response.StatusCode -eq 200
    } catch {
        return $false
    }
}

function Wait-ForEndpoint {
    param(
        [Parameter(Mandatory)][string]$Uri,
        [Parameter(Mandatory)][string]$Name
    )

    $deadline = (Get-Date).AddSeconds(90)
    while ((Get-Date) -lt $deadline) {
        if (Test-Endpoint -Uri $Uri) {
            Write-Host "  [OK] $Name is responding."
            return
        }
        Start-Sleep -Seconds 2
    }
    throw "$Name did not become ready within 90 seconds."
}

function Save-ProcessRecord {
    param(
        [Parameter(Mandatory)][System.Diagnostics.Process]$Process,
        [Parameter(Mandatory)][string]$Name
    )

    @{
        ProcessId = $Process.Id
        StartTimeUtcTicks = $Process.StartTime.ToUniversalTime().Ticks
    } | ConvertTo-Json | Set-Content -Path (Join-Path $runtimeDir "$Name.json") -Encoding ascii
}

function Assert-ServiceStopped {
    param([Parameter(Mandatory)][string]$Name)

    $recordPath = Join-Path $runtimeDir "$Name.json"
    if (-not (Test-Path $recordPath)) {
        return
    }

    try {
        $record = Get-Content -Path $recordPath -Raw | ConvertFrom-Json
        $process = Get-Process -Id ([int]$record.ProcessId) -ErrorAction SilentlyContinue
        if ($null -ne $process -and $process.StartTime.ToUniversalTime().Ticks -eq [long]$record.StartTimeUtcTicks) {
            throw "$Name is already running (PID $($record.ProcessId)). Run stop_all.bat before starting it again."
        }
    } catch {
        if ($_.Exception.Message -like "$Name is already running*") {
            throw
        }
        Write-Warning "Ignoring an unreadable or stale $Name process record."
    }
}

function Assert-PortAvailable {
    param(
        [Parameter(Mandatory)][int]$Port,
        [Parameter(Mandatory)][string]$Name
    )

    $listener = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if ($null -ne $listener) {
        $owner = Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue
        $ownerName = if ($null -ne $owner) { $owner.ProcessName } else { 'unknown process' }
        throw "Port $Port is already in use by $ownerName (PID $($listener.OwningProcess)); refusing to stop or replace it. Stop that application, then run run_all.bat again."
    }
}

function Stop-TrackedServices {
    $failed = $false
    foreach ($name in @('frontend', 'backend')) {
        $recordPath = Join-Path $runtimeDir "$name.json"
        if (-not (Test-Path $recordPath)) {
            Write-Host "${name}: no tracked process."
            continue
        }

        try {
            $record = Get-Content -Path $recordPath -Raw | ConvertFrom-Json
            $trackedPid = [int]$record.ProcessId
            $process = Get-Process -Id $trackedPid -ErrorAction SilentlyContinue

            if ($null -eq $process -or $process.StartTime.ToUniversalTime().Ticks -ne [long]$record.StartTimeUtcTicks) {
                Write-Host "${name}: already stopped; leaving unrelated processes untouched."
                Remove-Item -LiteralPath $recordPath -Force
                continue
            }

            Write-Host "Stopping $name (PID $trackedPid)..."
            & taskkill.exe /PID $trackedPid /T /F | Out-Null
            if ($LASTEXITCODE -ne 0) {
                throw "taskkill failed with exit code $LASTEXITCODE."
            }
            Remove-Item -LiteralPath $recordPath -Force
            Write-Host "  [OK] $name stopped."
        } catch {
            Write-Warning "Could not stop ${name}: $($_.Exception.Message)"
            $failed = $true
        }
    }

    return -not $failed
}

if ($Action -eq 'Stop') {
    if (-not (Stop-TrackedServices)) {
        exit 1
    }
    Write-Host 'All tracked Smart Home Security services are stopped.'
    exit 0
}

$launched = $false
try {
    Write-Host 'Smart Home Security - starting frontend and backend'

    if (-not (Test-Path $python)) {
        throw "Python environment not found at '$python'. Follow the setup steps in README.md first."
    }
    if ($null -eq (Get-Command npm -ErrorAction SilentlyContinue)) {
        throw 'npm was not found. Install Node.js 22.12 or newer, then open a new terminal.'
    }

    New-Item -ItemType Directory -Path $runtimeDir -Force | Out-Null
    Assert-ServiceStopped -Name 'backend'
    Assert-ServiceStopped -Name 'frontend'
    Assert-PortAvailable -Port 8000 -Name 'backend'
    Assert-PortAvailable -Port 5173 -Name 'frontend'

    if (-not (Test-Path (Join-Path $frontendDir 'node_modules'))) {
        Write-Host 'Frontend dependencies are missing; installing from package-lock.json (npm ci)...'
        Push-Location $frontendDir
        try {
            & npm ci
            if ($LASTEXITCODE -ne 0) {
                throw "npm ci failed with exit code $LASTEXITCODE."
            }
        } finally {
            Pop-Location
        }
    }

    Write-Host 'Starting FastAPI backend on http://127.0.0.1:8000 ...'
    $process = Start-Process -FilePath $python `
        -ArgumentList @('-m', 'uvicorn', 'backend.main:app', '--host', '127.0.0.1', '--port', '8000') `
        -WorkingDirectory $appRoot -PassThru
    Save-ProcessRecord -Process $process -Name 'backend'
    $launched = $true
    Wait-ForEndpoint -Uri 'http://127.0.0.1:8000/docs' -Name 'Backend API'

    Write-Host 'Starting Vite frontend on http://127.0.0.1:5173 ...'
    $process = Start-Process -FilePath $env:ComSpec `
        -ArgumentList @('/d', '/k', 'npm run dev -- --host 127.0.0.1') `
        -WorkingDirectory $frontendDir -PassThru
    Save-ProcessRecord -Process $process -Name 'frontend'
    Wait-ForEndpoint -Uri 'http://127.0.0.1:5173/' -Name 'Frontend'

    try {
        $arduino = Invoke-RestMethod -Uri 'http://127.0.0.1:8000/api/arduino/status' -TimeoutSec 3
        if ($arduino.arduino_connected) {
            Write-Host "  [OK] Arduino connected on $($arduino.configured_port)."
        } else {
            Write-Host '  [INFO] No Arduino detected; the application is running and hardware can connect later.'
        }
    } catch {
        Write-Warning "Backend is ready, but Arduino status could not be read: $($_.Exception.Message)"
    }

    Write-Host '  Frontend: http://127.0.0.1:5173'
    Write-Host '  API docs: http://127.0.0.1:8000/docs'
    Start-Process 'http://127.0.0.1:5173'
    Write-Host 'To stop both services, run stop_all.bat.'
} catch {
    Write-Host "ERROR: $($_.Exception.Message)"
    if ($launched) {
        Write-Host 'Stopping services started during this unsuccessful launch...'
        Stop-TrackedServices | Out-Null
    }
    exit 1
}
