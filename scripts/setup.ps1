$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $PSScriptRoot
Set-Location $RootDir

Write-Host "==> Preparing environment files..." -ForegroundColor Cyan
if (-not (Test-Path ".env") -and (Test-Path ".env.example")) {
    Copy-Item ".env.example" ".env"
    Write-Host "    Created .env from .env.example"
}
if (-not (Test-Path "frontend/.env") -and (Test-Path "frontend/.env.example")) {
    Copy-Item "frontend/.env.example" "frontend/.env"
    Write-Host "    Created frontend/.env from frontend/.env.example"
}

Write-Host "==> Setting up Python backend virtualenv..." -ForegroundColor Cyan
Push-Location "backend"
if (-not (Test-Path ".venv")) {
    python -m venv .venv
}
& ".\.venv\Scripts\python.exe" -m pip install --upgrade pip
& ".\.venv\Scripts\python.exe" -m pip install -r requirements.txt
Pop-Location

Write-Host "==> Installing frontend dependencies..." -ForegroundColor Cyan
Push-Location "frontend"
npm ci
Pop-Location

if (Test-Path "contracts/package.json") {
    Write-Host "==> Installing smart contract dependencies..." -ForegroundColor Cyan
    Push-Location "contracts"
    npm ci
    Pop-Location
}

Write-Host "==> Setup complete! Run .\scripts\start.ps1 to launch FYNDER." -ForegroundColor Green
