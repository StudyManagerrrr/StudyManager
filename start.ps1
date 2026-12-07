<#
.SYNOPSIS
  Khoi chay dong thoi Backend (cong 8000) va Frontend (cong 5173) cho StudyManager tren Windows.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\start.ps1
#>
$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$VenvPython = Join-Path $RepoRoot '.venv\Scripts\python.exe'
$PythonExe = if (Test-Path $VenvPython) { $VenvPython } else { 'python' }

if (-not (Test-Path (Join-Path $RepoRoot '.env'))) {
    Write-Warning "Chua thay file .env. Hay chay .\setup.ps1 va dien thong tin DATABASE_URL / AI_API_KEY trong .env."
}

$backendDir = Join-Path $RepoRoot 'backend'
$frontendDir = Join-Path $RepoRoot 'frontend'

Write-Host "-> Dang mo Backend (http://127.0.0.1:8000)..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList @(
    '-NoExit',
    '-Command',
    "Set-Location '$backendDir'; & '$PythonExe' -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload"
)

Write-Host "-> Dang mo Frontend (http://127.0.0.1:5173)..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList @(
    '-NoExit',
    '-Command',
    "Set-Location '$frontendDir'; npm run dev -- --host 127.0.0.1 --port 5173"
)

Write-Host ""
Write-Host "StudyManager dang chay:" -ForegroundColor Green
Write-Host "  Frontend : http://127.0.0.1:5173/" -ForegroundColor White
Write-Host "  Backend  : http://127.0.0.1:8000/api/docs" -ForegroundColor White
