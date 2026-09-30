<#
  dsh-test.ps1 — run the DeepSeek Harness CLI against an ISOLATED home,
  so plugin development never touches the daily-driver install.

  Why PowerShell: the paths contain Chinese characters, and a .cmd file is
  decoded with the OEM code page, which corrupts them.

  Usage:
    .\dsh-test.ps1 plugin --profile desktop add .\my-plugin.tgz
    .\dsh-test.ps1 plugin --profile desktop remove my-plugin
    .\dsh-test.ps1 --profile desktop --dump-config
    .\dsh-test.ps1 --profile desktop --no-open --port 4400
#>
[CmdletBinding()]
param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Args)

$ErrorActionPreference = 'Stop'

# --- the isolated home for the test instance --------------------------------
$DshTestHome = 'E:\dsh-test-home'

# --- the daily-driver app and its bundled Harness bootstrap -----------------
# Resolved from the install path so an app update cannot leave this stale.
$DshTestApp = 'D:\DeepSeek\DSH Desktop\DSH Desktop.exe'
$DshTestCli = Join-Path (Split-Path -Parent $DshTestApp) 'resources\app\node_modules\@deepseek-ai\dsh\lib\bin.js'

if (-not (Test-Path -LiteralPath $DshTestApp)) {
  Write-Host "[dsh-test] ERROR: app not found:" -ForegroundColor Red
  Write-Host "          $DshTestApp"
  exit 1
}

if (-not (Test-Path -LiteralPath $DshTestCli)) {
  Write-Host "[dsh-test] ERROR: Harness CLI entry not found:" -ForegroundColor Red
  Write-Host "          $DshTestCli"
  exit 1
}

if (-not (Test-Path -LiteralPath $DshTestHome)) {
  New-Item -ItemType Directory -Force -Path $DshTestHome | Out-Null
  Write-Host "[dsh-test] created isolated home: $DshTestHome"
}

# Override any inherited value so the two installs can never collide.
# ELECTRON_RUN_AS_NODE makes the Electron binary behave as plain Node, so this
# is the Harness CLI and not a second GUI (no single-instance-lock conflict).
if ($null -eq (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host '[dsh-test] WARNING: node is not on PATH; pnpm operations inside the CLI may fail.' -ForegroundColor Yellow
}
$env:DSH_HOME = $DshTestHome
$env:DSH_DESKTOP_DEFAULT_PROFILE = 'desktop'
$env:ELECTRON_RUN_AS_NODE = '1'

Write-Host "[dsh-test] DSH_HOME = $DshTestHome" -ForegroundColor Cyan
Write-Host "[dsh-test] profile  = $(Join-Path $DshTestHome 'profiles')" -ForegroundColor DarkGray
Write-Host ''

& $DshTestApp --expose-internals $DshTestCli @Args
exit $LASTEXITCODE
