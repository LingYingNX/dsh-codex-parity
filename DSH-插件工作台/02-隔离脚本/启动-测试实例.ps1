<#
  启动-测试实例.ps1 — launch the NEW DeepSeek Harness app with its own
  isolated DSH home, fully separate from the daily-driver app.

  The daily-driver app (DSH Desktop) keeps using the default ~/.dsh and is
  not affected by this script.

  Right-click → "Run with PowerShell", or:
    powershell -ExecutionPolicy Bypass -File .\启动-测试实例.ps1
#>
[CmdletBinding()]
param(
  [switch]$Console   # keep a console window open to watch host logs
)

$ErrorActionPreference = 'Stop'

# --- the isolated home for the test instance --------------------------------
$DshTestHome = 'E:\dsh-test-home'

# --- the daily-driver app ---------------------------------------------------
# DSH Desktop takes a per-user single-instance lock, so this cannot run beside
# the daily instance. Fully quit it first; or use .\dsh-test.ps1 for a CLI host.
$DshTestExe = 'D:\DeepSeek\DSH Desktop\DSH Desktop.exe'

if (-not (Test-Path -LiteralPath $DshTestExe)) {
  Write-Host '[ERROR] executable not found:' -ForegroundColor Red
  Write-Host "        $DshTestExe"
  # Only pause when a human is watching; otherwise a scripted run would hang.
  if (-not [Console]::IsInputRedirected) { Read-Host 'Press Enter to close' }
  exit 1
}

# DSH Desktop takes a per-user single-instance lock: launching it while the
# daily instance runs only focuses that window and silently ignores DSH_HOME.
$DshTestRunning = @(Get-Process -Name 'DSH Desktop' -ErrorAction SilentlyContinue)
if ($DshTestRunning.Count -gt 0) {
  Write-Host '[ERROR] DSH Desktop is already running - fully quit it first.' -ForegroundColor Red
  Write-Host '        A second launch would reuse that instance and ignore DSH_HOME.'
  Write-Host '        For a headless isolated host instead, run:'
  Write-Host '          .\dsh-test.ps1 --profile desktop --no-open --port 4380'
  # Only pause when a human is watching; otherwise a scripted run would hang.
  if (-not [Console]::IsInputRedirected) { Read-Host 'Press Enter to close' }
  exit 1
}

if (-not (Test-Path -LiteralPath $DshTestHome)) {
  New-Item -ItemType Directory -Force -Path $DshTestHome | Out-Null
  Write-Host "[setup] created isolated home: $DshTestHome"
}

Write-Host '============================================================' -ForegroundColor Cyan
Write-Host ' DeepSeek Harness  —  TEST INSTANCE' -ForegroundColor Cyan
Write-Host '============================================================' -ForegroundColor Cyan
Write-Host " DSH_HOME = $DshTestHome"
Write-Host ' (the daily-driver app keeps using the default ~/.dsh)'
Write-Host ''
Write-Host ' Plugins installed here are completely separate from your' -ForegroundColor DarkGray
Write-Host ' main install. Nothing shared except the app binaries.' -ForegroundColor DarkGray
Write-Host ''

# Override any inherited value so the two installs can never collide.
$env:DSH_HOME = $DshTestHome

if ($Console) {
  # Run in this console so host logs stay visible; the window closes
  # when the app exits.
  & $DshTestExe
} else {
  Start-Process -FilePath $DshTestExe -WorkingDirectory (Split-Path -Parent $DshTestExe) | Out-Null
}
exit 0
