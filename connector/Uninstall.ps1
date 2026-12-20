$root='HKCU:\Software\Classes\edgeclinical-scan'
$app=Join-Path $env:LOCALAPPDATA 'EdgeClinical\ScanConnector'
$inbox=Join-Path $env:LOCALAPPDATA 'EdgeClinical\ScanInbox'
if (Test-Path "$root\shell\open\command") {
  if ((Get-Item "$root\shell\open\command").GetValue('') -like "*$app*") { Remove-Item $root -Recurse -Force }
}
Write-Host "Protocol registration removed. IT should securely review and remove connector files in $app and residual scans in $inbox; no files have been deleted automatically."
