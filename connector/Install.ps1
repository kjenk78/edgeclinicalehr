# Per-user installer. IT must review/sign the package under its normal policy.
# No execution policy bypass, admin elevation, network service or cloud secret.
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'Common.ps1')
Add-Type -AssemblyName System.Windows.Forms
try {
  $answer=[Windows.Forms.MessageBox]::Show('Install EdgeClinical Scan Manager 1.1.0 for this Windows account? This is an unsigned pilot for fictional-data testing only. Close any running Scan Manager before installation.','EdgeClinical Scan Manager setup','OKCancel','Question')
  if ($answer -ne [Windows.Forms.DialogResult]::OK) {exit}
  $root='HKCU:\Software\Classes\edgeclinical-scan'
  if (Test-Path $root) {
    $current=Get-Item -LiteralPath "$root\shell\open\command" -ErrorAction SilentlyContinue
    if ($null -eq $current -or $current.GetValue('') -notlike "*$script:AppDir*") { throw 'Protocol belongs to another application. Contact IT.' }
  }
  New-Item -ItemType Directory -Path $script:AppDir,$script:InboxDir -Force | Out-Null
  # Refuse redirected or shared/reparse directories; IT must verify ACLs and encryption.
  foreach ($dir in @($script:AppDir,$script:InboxDir)) {
    if ((Get-Item -LiteralPath $dir).Attributes -band [IO.FileAttributes]::ReparsePoint) {throw 'Redirected folders are not supported.'}
  }
  foreach ($file in @('Common.ps1','Manager.ps1','Scan.ps1','Uninstall.ps1','README.txt')) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination (Join-Path $script:AppDir $file) -Force
  }
  Set-Content -LiteralPath (Join-Path $script:InboxDir 'edgeclinical-connector.json') -Value '{"connector":"EdgeClinical Scan Connector","version":2,"managerVersion":"1.1.0"}' -Encoding Ascii
  New-Item -Path $root -Force | Out-Null
  Set-Item -Path $root -Value 'URL:EdgeClinical Scan Manager'
  New-ItemProperty -Path $root -Name 'URL Protocol' -Value '' -PropertyType String -Force | Out-Null
  New-Item -Path "$root\shell\open\command" -Force | Out-Null
  $command='"'+$script:PsExe+'" -NoProfile -STA -WindowStyle Hidden -File "'+(Join-Path $script:AppDir 'Scan.ps1')+'" "%1"'
  Set-Item -Path "$root\shell\open\command" -Value $command
  Set-ManagerShortcut $script:MenuLink $true $false
  $null=[Windows.Forms.MessageBox]::Show("Scan Manager installed. In EdgeClinical, select this dedicated folder: $script:InboxDir. Test only with fictional documents.",'EdgeClinical Scan Manager setup','OK','Information')
  Start-Process -FilePath $script:PsExe -ArgumentList ('-NoProfile -STA -WindowStyle Hidden -File "'+(Join-Path $script:AppDir 'Manager.ps1')+'"')
} catch {
  [Windows.Forms.MessageBox]::Show(('Setup did not finish. Contact IT. '+$_.Exception.Message),'EdgeClinical Scan Manager setup','OK','Warning') | Out-Null
  exit 1
}
