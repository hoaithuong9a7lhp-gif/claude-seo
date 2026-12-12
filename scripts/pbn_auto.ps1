<#
.SYNOPSIS
  Windows bootstrap for the domain screening run (scripts/pbn_auto.py).

.DESCRIPTION
  Installs Python and Git with winget when missing, clones or updates the
  repository in $HOME\claude-seo, creates a virtual environment, installs
  'requests', then runs pbn_auto.py: download the sheet tab(s), import,
  Wayback + RDAP enrichment, scoring, and a CSV shortlist that is opened
  at the end. Nothing is bought.

  Re-running is safe: enrichment resumes where it stopped.

.EXAMPLE
  & ([scriptblock]::Create((irm https://raw.githubusercontent.com/hoaithuong9a7lhp-gif/claude-seo/claude/sleepy-noether-jyezaw/scripts/pbn_auto.ps1))) -Niche "travel,hotel"

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\pbn_auto.ps1 -Niche "travel" -SkipEnrich
#>
param(
    [string]$Niche = "",
    [string]$SheetId = "1EUrS55KFp-xMMU1XzYqezwqcTznB-N3s-hQMKOB3AXI",
    [string[]]$Tab = @("Kho PBN"),
    [string]$Tlds = "com,net,org,co.uk,de,nl,ca,us,fr,it,se",
    [double]$MaxPrice = 0,
    [int]$Samples = 3,
    [switch]$SkipEnrich,
    [string]$RepoUrl = "https://github.com/hoaithuong9a7lhp-gif/claude-seo.git",
    [string]$Branch = "claude/sleepy-noether-jyezaw",
    [string]$Dir = (Join-Path $HOME "claude-seo")
)

$ErrorActionPreference = "Stop"

function Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }

function Update-PathFromRegistry {
    $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" +
                [Environment]::GetEnvironmentVariable("Path", "User")
}

function Ensure-Tool($command, $wingetId) {
    if (Get-Command $command -ErrorAction SilentlyContinue) { return }
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
        throw "$command is missing and winget is not available. Install it manually, then re-run."
    }
    Step "Installing $wingetId"
    winget install --id $wingetId -e --silent --accept-source-agreements --accept-package-agreements
    Update-PathFromRegistry
    if (-not (Get-Command $command -ErrorAction SilentlyContinue)) {
        throw "$command still not found after install. Close PowerShell, open it again, re-run."
    }
}

Step "Checking Python and Git"
Ensure-Tool "py" "Python.Python.3.12"
Ensure-Tool "git" "Git.Git"

if (Test-Path (Join-Path $Dir ".git")) {
    Step "Updating $Dir"
    git -C $Dir fetch origin $Branch
    git -C $Dir checkout $Branch
    git -C $Dir pull --ff-only origin $Branch
} else {
    Step "Cloning into $Dir"
    git clone -b $Branch $RepoUrl $Dir
}
Set-Location $Dir

$py = Join-Path $Dir ".venv\Scripts\python.exe"
if (-not (Test-Path $py)) {
    Step "Creating virtual environment"
    py -3 -m venv .venv
}
Step "Installing requests"
& $py -m pip install --quiet --disable-pip-version-check requests

$out = Join-Path $Dir "shortlist.csv"
$runArgs = @("scripts\pbn_auto.py", "--sheet-id", $SheetId, "--tlds", $Tlds,
             "--samples", "$Samples", "--out", $out)
foreach ($t in $Tab) { $runArgs += @("--tab", $t) }
if ($Niche)      { $runArgs += @("--niche", $Niche) }
if ($MaxPrice -gt 0) { $runArgs += @("--max-price", "$MaxPrice") }
if ($SkipEnrich) { $runArgs += "--skip-enrich" }

Step "Screening domains (Wayback + RDAP can take hours; Ctrl+C is safe, re-run to resume)"
$log = Join-Path $Dir "pbn_auto_last.json"
& $py @runArgs | Tee-Object -FilePath $log
if ($LASTEXITCODE -ne 0) { throw "pbn_auto.py exited with code $LASTEXITCODE (see $log)" }

Step "Done. Summary: $log"
if (Test-Path $out) { Invoke-Item $out }
