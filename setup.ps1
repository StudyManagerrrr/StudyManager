<#
.SYNOPSIS
  Tu dong cai dat moi truong cho StudyManager tren may ao Windows:
  Python 3.11, Node.js LTS, Tesseract OCR (tuy chon), virtualenv, goi Backend & Frontend.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\setup.ps1
  powershell -ExecutionPolicy Bypass -File .\setup.ps1 -SkipTesseract
#>
param(
    [switch]$SkipTesseract
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $RepoRoot

function Refresh-SessionPath {
    $machinePath = [Environment]::GetEnvironmentVariable('Path', 'Machine')
    $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
    $env:Path = ($machinePath, $userPath | Where-Object { $_ }) -join ';'
}

function Test-CommandExists {
    param([string]$Name)
    return [bool](Get-Command $Name -ErrorAction SilentlyContinue)
}

function Install-WithWinget {
    param(
        [string]$PackageId,
        [string]$DisplayName
    )
    if (-not (Test-CommandExists 'winget')) {
        throw "Khong tim thay winget. Hay cai App Installer (Microsoft Store) hoac cai $DisplayName thu cong roi chay lai setup.ps1."
    }
    Write-Host "-> Dang cai $DisplayName ($PackageId) qua winget..." -ForegroundColor Cyan
    winget install --id $PackageId --exact --silent --accept-package-agreements --accept-source-agreements
    if ($LASTEXITCODE -ne 0) {
        throw "Cai $DisplayName that bai (exit code $LASTEXITCODE)."
    }
    Refresh-SessionPath
}

function Find-PythonExe {
    foreach ($cmd in @('python', 'py')) {
        if (Test-CommandExists $cmd) {
            try {
                $ver = & $cmd --version 2>&1
                if ($ver -match 'Python 3\.(1[1-9]|[2-9]\d)') {
                    return $cmd
                }
            } catch {}
        }
    }
    $candidates = @(
        "$env:LocalAppData\Programs\Python\Python311\python.exe",
        "$env:LocalAppData\Programs\Python\Python312\python.exe",
        "$env:ProgramFiles\Python311\python.exe",
        "$env:ProgramFiles\Python312\python.exe"
    )
    foreach ($p in $candidates) {
        if (Test-Path $p) { return $p }
    }
    return $null
}

Write-Host "=== StudyManager Windows Auto-Setup ===" -ForegroundColor Green

# 1. Python 3.11+
$pythonCmd = Find-PythonExe
if (-not $pythonCmd) {
    Install-WithWinget -PackageId 'Python.Python.3.11' -DisplayName 'Python 3.11'
    $pythonCmd = Find-PythonExe
    if (-not $pythonCmd) {
        throw "Da cai Python 3.11 nhung chua tim thay tren PATH. Hay dong va mo lai PowerShell roi chay lai .\setup.ps1."
    }
}
Write-Host "[OK] Python: $(& $pythonCmd --version 2>&1)" -ForegroundColor Green

# 2. Node.js LTS + npm
if (-not (Test-CommandExists 'node') -or -not (Test-CommandExists 'npm')) {
    Install-WithWinget -PackageId 'OpenJS.NodeJS.LTS' -DisplayName 'Node.js LTS'
    if (-not (Test-CommandExists 'node') -or -not (Test-CommandExists 'npm')) {
        $nodeDir = "$env:ProgramFiles\nodejs"
        if (Test-Path $nodeDir) { $env:Path = "$nodeDir;$env:Path" }
    }
    if (-not (Test-CommandExists 'node') -or -not (Test-CommandExists 'npm')) {
        throw "Da cai Node.js nhung chua tim thay tren PATH. Hay mo lai PowerShell roi chay lai .\setup.ps1."
    }
}
Write-Host "[OK] Node.js: $(node -v) | npm: $(npm -v)" -ForegroundColor Green

# 3. Tesseract OCR (optional)
if (-not $SkipTesseract) {
    $tessExe = Get-Command 'tesseract' -ErrorAction SilentlyContinue
    $tessPaths = @(
        "$env:LocalAppData\Programs\Tesseract-OCR\tesseract.exe",
        "$env:ProgramFiles\Tesseract-OCR\tesseract.exe"
    )
    $foundTess = if ($tessExe) { $tessExe.Source } else { $tessPaths | Where-Object { Test-Path $_ } | Select-Object -First 1 }
    if (-not $foundTess) {
        Install-WithWinget -PackageId 'UB-Mannheim.TesseractOCR' -DisplayName 'Tesseract OCR'
        $foundTess = $tessPaths | Where-Object { Test-Path $_ } | Select-Object -First 1
    }
    if ($foundTess) {
        Write-Host "[OK] Tesseract: $foundTess" -ForegroundColor Green
        $tessDataDir = Join-Path (Split-Path -Parent $foundTess) 'tessdata'
        $vieFile = Join-Path $tessDataDir 'vie.traineddata'
        if ((Test-Path $tessDataDir) -and -not (Test-Path $vieFile)) {
            Write-Host "-> Dang tai goi ngon ngu tieng Viet (vie.traineddata) cho Tesseract..." -ForegroundColor Cyan
            try {
                Invoke-WebRequest -Uri 'https://github.com/tesseract-ocr/tessdata_fast/raw/main/vie.traineddata' -OutFile $vieFile -UseBasicParsing
                Write-Host "[OK] Da tai vie.traineddata" -ForegroundColor Green
            } catch {
                Write-Warning "Khong the tai tu dong vie.traineddata (co the do quyen thu muc hoac mang). Ban co the tai thu cong sau."
            }
        }
    }
}

# 4. Backend virtualenv + requirements
$venvDir = Join-Path $RepoRoot '.venv'
$venvPython = Join-Path $venvDir 'Scripts\python.exe'
if (-not (Test-Path $venvPython)) {
    Write-Host "-> Dang tao moi truong ao Python (.venv)..." -ForegroundColor Cyan
    & $pythonCmd -m venv $venvDir
}
Write-Host "-> Dang cai dat goi Backend..." -ForegroundColor Cyan
& $venvPython -m pip install --upgrade pip
& $venvPython -m pip install -r (Join-Path $RepoRoot 'backend\requirements.txt')
if (-not $SkipTesseract) {
    & $venvPython -m pip install pytesseract Pillow
}

# 5. Frontend dependencies
Write-Host "-> Dang cai dat goi Frontend (npm install)..." -ForegroundColor Cyan
Push-Location (Join-Path $RepoRoot 'frontend')
try {
    npm install
    if ($LASTEXITCODE -ne 0) { throw "npm install that bai." }
} finally {
    Pop-Location
}

# 6. .env bootstrap
$envFile = Join-Path $RepoRoot '.env'
$envExample = Join-Path $RepoRoot '.env.example'
if (-not (Test-Path $envFile) -and (Test-Path $envExample)) {
    Copy-Item $envExample $envFile
    Write-Host "[!] Da tao .env tu .env.example. Hay dien DATABASE_URL va AI_API_KEY trong .env truoc khi chay!" -ForegroundColor Yellow
} else {
    Write-Host "[OK] File .env da ton tai." -ForegroundColor Green
}

Write-Host ""
Write-Host "=== Hoan tat cai dat! Chay du an bang lenh: .\start.ps1 ===" -ForegroundColor Green
