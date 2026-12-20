$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'Common.ps1')
$root='HKCU:\Software\Classes\edgeclinical-scan'
if (Test-Path "$root\shell\open\command") {
  if ((Get-Item "$root\shell\open\command").GetValue('') -like "*$script:AppDir*") {Remove-Item $root -Recurse -Force}
}
foreach ($link in @($script:StartupLink,$script:MenuLink)) {
  if (Get-OwnShortcut $link) {Remove-Item -LiteralPath $link -Force}
}
Write-Host "Registration and matching shortcuts removed. Exit Scan Manager from its tray icon. IT should securely review and remove $script:AppDir and $script:InboxDir; no scan files have been deleted automatically."
