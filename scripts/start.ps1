$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $RootDir "backend"
$FrontendDir = Join-Path $RootDir "frontend"
$BackendPython = Join-Path $BackendDir ".venv\Scripts\python.exe"

if (-not (Test-Path $BackendPython)) {
    Write-Error "backend\.venv not found. Run .\scripts\setup.ps1 first."
    exit 1
}

Write-Host "==> Starting FYNDER Backend on http://127.0.0.1:8001 ..." -ForegroundColor Cyan
$BackendProc = Start-Process -FilePath $BackendPython `
    -ArgumentList "-m", "uvicorn", "app.main:app", "--reload", "--host", "127.0.0.1", "--port", "8001" `
    -WorkingDirectory $BackendDir `
    -PassThru

try {
    Write-Host "==> Starting FYNDER Frontend on http://127.0.0.1:5174 (API -> :8001/api/v1) ..." -ForegroundColor Cyan
    $env:VITE_API_BASE_URL = "http://127.0.0.1:8001/api/v1"
    $env:VITE_WS_BASE_URL = "ws://127.0.0.1:8001/api/v1/ws"
    Push-Location $FrontendDir
    npm run dev -- --host 127.0.0.1 --port 5174
}
finally {
    Pop-Location
    if ($BackendProc -and -not $BackendProc.HasExited) {
        Write-Host "==> Stopping FYNDER Backend (PID $($BackendProc.Id))..." -ForegroundColor Yellow
        Stop-Process -Id $BackendProc.Id -Force -ErrorAction SilentlyContinue
    }
}
