<#
.SYNOPSIS
  Windows bootstrap for the domain screening run (scripts/pbn_auto.py).

.DESCRIPTION
  Installs Python and Git with winget when missing, clones or updates the
  repository in $HOME\claude-seo, creates a virtual environment, installs
  'requests', then runs pbn_auto.py: download the sheet tab(s), import,
  Wayback + RDAP enrichment, scoring, and a CSV shortlist that is opened
  at the end. Nothing is bought. Afterwards the SEO Control Center dashboard
  (scripts/seo_dashboard.py, Vietnamese UI) opens in the browser on
  127.0.0.1; close it with Ctrl+C in this window.

  Re-running is safe: enrichment resumes where it stopped.

.EXAMPLE
  & ([scriptblock]::Create((irm https://raw.githubusercontent.com/hoaithuong9a7lhp-gif/claude-seo/claude/sleepy-noether-jyezaw/scripts/pbn_auto.ps1))) -Niche "travel,hotel"

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\pbn_auto.ps1 -Niche "travel" -SkipEnrich

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File $HOME\pbn_auto.ps1 -DashboardOnly

.EXAMPLE
  # Domains to BUY and build new sites: GoDaddy closeouts ($5-$50 buy now),
  # pre-filtered, then Wayback-checked. Skips the partner sheet.
  powershell -ExecutionPolicy Bypass -File $HOME\pbn_auto.ps1 -GoDaddy closeout -NoSheet

.EXAMPLE
  # Partner inventory: look up every site's nameservers (RDAP) and report
  # which ones share a nameserver set (exposed network footprint).
  powershell -ExecutionPolicy Bypass -File $HOME\pbn_auto.ps1 -NsCheck
#>
param(
    [string]$Niche = "",
    [string]$SheetId = "1EUrS55KFp-xMMU1XzYqezwqcTznB-N3s-hQMKOB3AXI",
    [string[]]$Tab = @("Kho PBN"),
    [string]$Tlds = "com,net,org,co.uk,de,nl,ca,us,fr,it,se",
    [double]$MaxPrice = 0,
    [int]$Samples = 3,
    [switch]$SkipEnrich,
    [switch]$NotPartner,
    [string[]]$GoDaddy = @(),
    [double]$GoDaddyMaxPrice = 60,
    [int]$GoDaddyMinAge = 5,
    [int]$GoDaddyKeep = 300,
    [switch]$NoSheet,
    [switch]$NsCheck,
    [switch]$DashboardOnly,
    [switch]$NoDashboard,
    [int]$Port = 8765,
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

if ($DashboardOnly) {
    Step "Opening dashboard at http://127.0.0.1:$Port (Ctrl+C to stop)"
    & $py scripts\seo_dashboard.py serve --port $Port
    exit $LASTEXITCODE
}

$out = Join-Path $Dir "shortlist.csv"
if ($NsCheck) {
    Step "Looking up nameservers of partner sites (RDAP; Ctrl+C is safe, re-run to resume)"
    & $py scripts\domain_intel.py ns-check --preset partner-ns-unchecked
    if ($LASTEXITCODE -ne 0) { throw "ns-check exited with code $LASTEXITCODE" }
    $fp = Join-Path $Dir "footprint_partner.json"
    & $py scripts\domain_intel.py footprint --where "listing_type=partner" | Set-Content -Path $fp -Encoding UTF8
    Step "Nameserver clusters saved to $fp (dashboard preset: partner-ns-exposed)"
    $out = $fp
} else {
$runArgs = @("scripts\pbn_auto.py", "--tlds", $Tlds, "--samples", "$Samples", "--out", $out)
if (-not $NoSheet) {
    $runArgs += @("--sheet-id", $SheetId)
    foreach ($t in $Tab) { $runArgs += @("--tab", $t) }
}
foreach ($f in $GoDaddy) { $runArgs += @("--godaddy", $f) }
if ($GoDaddy.Count -gt 0) {
    $runArgs += @("--godaddy-max-price", $GoDaddyMaxPrice.ToString([Globalization.CultureInfo]::InvariantCulture), "--godaddy-min-age", "$GoDaddyMinAge",
                  "--godaddy-keep", "$GoDaddyKeep")
}
if ($Niche)      { $runArgs += @("--niche", $Niche) }
if ($MaxPrice -gt 0) { $runArgs += @("--max-price", $MaxPrice.ToString([Globalization.CultureInfo]::InvariantCulture)) }
if ($SkipEnrich) { $runArgs += "--skip-enrich" }
# The default sheet is a partner's inventory: they keep the domains, you sell placements.
if (-not $NotPartner -and -not $NoSheet) { $runArgs += "--partner" }

Step "Screening domains (Wayback + RDAP can take hours; Ctrl+C is safe, re-run to resume)"
$log = Join-Path $Dir "pbn_auto_last.json"
& $py @runArgs | Tee-Object -FilePath $log
if ($LASTEXITCODE -ne 0) { throw "pbn_auto.py exited with code $LASTEXITCODE (see $log)" }
Step "Done. Summary: $log"
}

if (Test-Path (Join-Path $Dir "cloudflare\wrangler.toml")) {
    Step "Syncing with the Cloudflare dashboard"
    & $py scripts\cf_sync.py sync
    if (Test-Path $out) { Invoke-Item $out }
} elseif ($NoDashboard) {
    if (Test-Path $out) { Invoke-Item $out }
} else {
    Step "Opening dashboard at http://127.0.0.1:$Port (Ctrl+C to stop). Shortlist CSV: $out"
    & $py scripts\seo_dashboard.py serve --port $Port --no-sync
}
