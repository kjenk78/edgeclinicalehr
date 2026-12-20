# Run as the clinic workstation user, after IT review/signing. No admin or
# execution-policy bypass is required or requested by this script.
$ErrorActionPreference = 'Stop'
$app = Join-Path $env:LOCALAPPDATA 'EdgeClinical\ScanConnector'
$inbox = Join-Path $env:LOCALAPPDATA 'EdgeClinical\ScanInbox'
New-Item -ItemType Directory -Path $app,$inbox -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Scan.ps1') -Destination (Join-Path $app 'Scan.ps1') -Force
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Uninstall.ps1') -Destination (Join-Path $app 'Uninstall.ps1') -Force
Set-Content -LiteralPath (Join-Path $inbox 'edgeclinical-connector.json') -Value '{"connector":"EdgeClinical Scan Connector","version":1}' -Encoding Ascii
$root = 'HKCU:\Software\Classes\edgeclinical-scan'
if (Test-Path $root) {
  $current = (Get-Item -LiteralPath "$root\shell\open\command" -ErrorAction SilentlyContinue)
  if ($null -eq $current -or $current.GetValue('') -notlike "*$app*") { throw 'Protocol already assigned to another application. Contact IT.' }
}
New-Item -Path $root -Force | Out-Null
Set-Item -Path $root -Value 'URL:EdgeClinical Scan Connector'
New-ItemProperty -Path $root -Name 'URL Protocol' -Value '' -PropertyType String -Force | Out-Null
New-Item -Path "$root\shell\open\command" -Force | Out-Null
$psExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$script = Join-Path $app 'Scan.ps1'
$command = '"' + $psExe + '" -NoProfile -STA -File "' + $script + '" "%1"'
Set-Item -Path "$root\shell\open\command" -Value $command
Write-Host "Installed user-scoped connector. In EdgeClinical, select this dedicated folder: $inbox"
Write-Host 'Use a managed encrypted Windows workstation. Test only with fictional documents until approved.'
