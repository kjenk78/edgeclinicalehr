# Run on a disposable Windows CI VM only (no clinic or patient data).
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$installer=(Resolve-Path artifacts\EdgeClinical_Scan_Manager_Setup.exe).Path
$app=Join-Path $env:LOCALAPPDATA 'EdgeClinical\ScanManager\EdgeClinicalScanManager.exe'
$inbox=Join-Path $env:LOCALAPPDATA 'EdgeClinical\ScanInbox'
$protocol='HKCU:\Software\Classes\edgeclinical-scan\shell\open\command'
if (Test-Path $protocol) { throw 'Existing protocol: only test on clean VM.' }
$before=Get-ExecutionPolicy -List | Out-String
$p=Start-Process $installer -ArgumentList '/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART' -Wait -PassThru
if ($p.ExitCode -ne 0 -or !(Test-Path $app)) { throw "Install failed: $($p.ExitCode)" }
$actual=(Get-Item $protocol).GetValue('')
if ($actual -cne ('"'+$app+'" "%1"')) { throw "Incorrect protocol registration." }
$p=Start-Process $app -ArgumentList '--self-test' -Wait -PassThru
if ($p.ExitCode -ne 0) { throw 'Installed executable self-test failed.' }
New-Item -ItemType Directory -Force $inbox | Out-Null
$sentinel=Join-Path $inbox 'fictional-test-preserve.txt'
Set-Content $sentinel 'fictional-data-only'
$uninstaller=Get-ChildItem (Split-Path $app) -Filter 'unins*.exe' | Select-Object -First 1
if (!$uninstaller) { throw 'Uninstaller is missing.' }
$p=Start-Process $uninstaller.FullName -ArgumentList '/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART' -Wait -PassThru
# Inno uninstall can hand off to a temporary process; allow cleanup to finish.
for ($i=0;$i -lt 30 -and ((Test-Path $app) -or (Test-Path $protocol));$i++){Start-Sleep -Seconds 1}
if ($p.ExitCode -ne 0 -or (Test-Path $protocol) -or (Test-Path $app) -or !(Test-Path $sentinel)) { throw 'Uninstall did not clean its registration or preserve the inbox.' }
if ((Get-ExecutionPolicy -List | Out-String) -cne $before) { throw 'Execution policy changed.' }
Write-Host 'Native installer and uninstall smoke test passed; actual WIA hardware not tested.'
