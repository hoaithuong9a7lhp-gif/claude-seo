<#
.SYNOPSIS
  Put the SEO Control Center dashboard on Cloudflare (Workers + D1).

.DESCRIPTION
  1. Installs Node.js LTS with winget when missing.
  2. Clones or updates the repository in $HOME\claude-seo, creates the venv.
  3. Installs wrangler (cloudflare\node_modules) and runs `wrangler login`
     (browser opens: sign in to YOUR Cloudflare account).
  4. Creates the D1 database once and writes cloudflare\wrangler.toml.
  5. Uploads the local Domain Intelligence data (scripts\cf_sync.py).
  6. Deploys the Worker and prints its URL.
  7. Asks for the Cloudflare Access team domain + AUD tag. Until both are
     set the Worker refuses every request (nobody can open it).

  Re-running is safe: it re-syncs and re-deploys.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File $HOME\cf_deploy.ps1
#>
param(
    [string]$RepoUrl = "https://github.com/hoaithuong9a7lhp-gif/claude-seo.git",
    [string]$Branch = "claude/sleepy-noether-jyezaw",
    [string]$Dir = (Join-Path $HOME "claude-seo"),
    [string]$DbName = "claude-seo-intel",
    [string]$TeamDomain = "",
    [string]$Aud = "",
    [string]$AllowedEmails = ""
)

$ErrorActionPreference = "Stop"
function Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }
# Run a native command and capture stdout+stderr as text. Windows PowerShell 5.1
# turns redirected stderr into terminating errors under "Stop", so relax it here.
function Run-Native([scriptblock]$Block) {
    $old = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try { (& $Block 2>&1 | ForEach-Object { "$_" }) -join "`n" } finally { $ErrorActionPreference = $old }
}
function Update-PathFromRegistry {
    $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" +
                [Environment]::GetEnvironmentVariable("Path", "User")
}
function Ensure-Tool($cmd, $wingetId) {
    if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
        Step "Installing $wingetId"
        winget install -e --id $wingetId --accept-package-agreements --accept-source-agreements
        Update-PathFromRegistry
        if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
            throw "$cmd still not found. Close this window, open a new PowerShell and run again."
        }
    }
}

Step "Checking tools"
Ensure-Tool git "Git.Git"
Ensure-Tool py "Python.Python.3.12"
Ensure-Tool node "OpenJS.NodeJS.LTS"

if (Test-Path (Join-Path $Dir ".git")) {
    Step "Updating $Dir"
    git -C $Dir pull --ff-only origin $Branch
} else {
    Step "Cloning into $Dir"
    git clone -b $Branch $RepoUrl $Dir
}
Set-Location $Dir
$py = Join-Path $Dir ".venv\Scripts\python.exe"
if (-not (Test-Path $py)) { py -3 -m venv .venv }
& $py -m pip install --quiet --disable-pip-version-check requests

$cf = Join-Path $Dir "cloudflare"
Set-Location $cf
$wr = Join-Path $cf "node_modules\.bin\wrangler.cmd"
if (Test-Path $wr) {
    Step "wrangler already installed"
} else {
    Step "Installing wrangler (about 100 MB, 2-10 minutes; the screen can stay still - do NOT press Ctrl+C)"
    # npm.cmd, not npm.ps1: works whatever the PowerShell execution policy is
    $npm = (Get-Command npm.cmd -ErrorAction SilentlyContinue).Source
    if (-not $npm) { throw "npm not found. Close this window, open a new PowerShell and run again." }
    & $npm install --no-audit --no-fund --progress=true --loglevel=http
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $wr)) {
        throw "npm install failed (code $LASTEXITCODE). Check the internet connection and run again."
    }
}

Step "Cloudflare login (a browser window opens if needed)"
$who = Run-Native { & $wr whoami }
if ($LASTEXITCODE -ne 0 -or $who -match "not authenticated") {
    & $wr login
    if ($LASTEXITCODE -ne 0) { throw "wrangler login failed" }
}

$toml = Join-Path $cf "wrangler.toml"
$firstRun = -not (Test-Path $toml)
if ($firstRun) {
    Step "Creating D1 database '$DbName'"
    $out = Run-Native { & $wr d1 create $DbName }
    $uuid = [regex]::Match($out, "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}").Value
    if (-not $uuid) {
        # already exists: look it up
        $list = Run-Native { & $wr d1 list --json }
        $json = $list.Substring([Math]::Max($list.IndexOf("["), 0))
        $db = ($json | ConvertFrom-Json) | Where-Object { $_.name -eq $DbName } | Select-Object -First 1
        if ($db) { $uuid = $db.uuid }
    }
    if (-not $uuid) { throw "Could not create or find D1 database '$DbName':`n$out" }
    (Get-Content (Join-Path $cf "wrangler.template.toml") -Raw).Replace("__DATABASE_ID__", $uuid) |
        Set-Content -Path $toml -Encoding UTF8
}

function Set-TomlVar($name, $value) {
    $text = Get-Content $toml -Raw
    $text = [regex]::Replace($text, "(?m)^$name = "".*""", "$name = ""$value""")
    Set-Content -Path $toml -Value $text -Encoding UTF8
}
if ($TeamDomain -or $Aud) {
    if ($TeamDomain -notmatch '^[a-z0-9-]+\.cloudflareaccess\.com$') { throw "TeamDomain must look like yourteam.cloudflareaccess.com" }
    if ($Aud -notmatch '^[a-f0-9]{64}$') { throw "Aud must be the 64-character AUD tag" }
    Set-TomlVar "ACCESS_TEAM_DOMAIN" $TeamDomain
    Set-TomlVar "ACCESS_AUD" $Aud
}
if ($AllowedEmails) {
    if ($AllowedEmails -notmatch '^[^"\s]+$') { throw "AllowedEmails: comma separated, no spaces" }
    Set-TomlVar "ALLOWED_EMAILS" $AllowedEmails
}

Set-Location $Dir
if ($firstRun) {
    Step "Uploading data to D1 (first time, can take a few minutes)"
    & $py scripts\cf_sync.py init
} else {
    Step "Syncing with D1"
    & $py scripts\cf_sync.py sync
}
if ($LASTEXITCODE -ne 0) { throw "cf_sync failed" }

Set-Location $cf
Step "Deploying the Worker (first time: wrangler may ask you to pick a workers.dev subdomain)"
& $wr deploy
if ($LASTEXITCODE -ne 0) { throw "wrangler deploy failed" }

$text = Get-Content $toml -Raw
if ($text -match 'ACCESS_AUD = ""') {
    Write-Host ""
    Write-Host "LAST STEP - turn on the login (the Worker refuses everyone until you do):" -ForegroundColor Yellow
    Write-Host "  1. dash.cloudflare.com > Workers & Pages > claude-seo-control > Settings > Domains & Routes"
    Write-Host "  2. On the workers.dev row choose 'Enable Cloudflare Access' (or Zero Trust > Access > Applications)."
    Write-Host "  3. Add a policy that allows only your email."
    Write-Host "  4. Copy the 'AUD tag' and your team domain (xxx.cloudflareaccess.com), then run:"
    Write-Host "     powershell -ExecutionPolicy Bypass -File $HOME\cf_deploy.ps1 -TeamDomain xxx.cloudflareaccess.com -Aud PASTE_AUD_TAG_HERE"
} else {
    Step "Done. Open the https://claude-seo-control.<your-subdomain>.workers.dev address printed above."
    Write-Host "After each screening run: & $py scripts\cf_sync.py sync   (pbn_auto.ps1 does this automatically)"
}
