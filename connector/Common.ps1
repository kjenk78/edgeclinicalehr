# Shared local-only Windows WIA / Scan Manager helpers.
$ErrorActionPreference = 'Stop'
$script:AppDir = Join-Path $env:LOCALAPPDATA 'EdgeClinical\ScanConnector'
$script:InboxDir = Join-Path $env:LOCALAPPDATA 'EdgeClinical\ScanInbox'
$script:PrefFile = Join-Path $script:AppDir 'preferences.json'
$script:PsExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$script:StartupLink = Join-Path ([Environment]::GetFolderPath('Startup')) 'EdgeClinical Scan Manager.lnk'
$script:MenuLink = Join-Path ([Environment]::GetFolderPath('Programs')) 'EdgeClinical Scan Manager.lnk'
$script:JpegFormat = '{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}'
$script:TiffFormat = '{B96B3CB1-0728-11D3-9D7B-0000F81EF32E}'

function Get-ScannerPreferences {
  $p = @{ deviceId = ''; mode = 'single'; startAtLogon = $false }
  if (Test-Path -LiteralPath $script:PrefFile -PathType Leaf) {
    try {
      if ((Get-Item -LiteralPath $script:PrefFile).Length -le 8192) {
        $v = Get-Content -LiteralPath $script:PrefFile -Raw | ConvertFrom-Json
        if ($v.deviceId -is [string] -and $v.deviceId.Length -le 2048) { $p.deviceId = $v.deviceId }
        if ($v.mode -in @('single','manual','driver')) { $p.mode = [string]$v.mode }
        if ($v.startAtLogon -is [bool]) { $p.startAtLogon = $v.startAtLogon }
      }
    } catch { }
  }
  return $p
}
function Get-WiaScanners {
  $mgr = New-Object -ComObject WIA.DeviceManager
  for ($i=1; $i -le $mgr.DeviceInfos.Count; $i++) {
    $device = $mgr.DeviceInfos.Item($i)
    if ([int]$device.Type -ne 1) { continue }
    $id = [string]$device.DeviceID
    $name = $id
    try { $name = [string]$device.Properties.Item('Name').Value } catch { }
    [pscustomobject]@{ Id = $id; Name = $name; Info = $device }
  }
}
function Get-OwnShortcut($Path) {
  if (!(Test-Path -LiteralPath $Path)) { return $false }
  $shell = New-Object -ComObject WScript.Shell
  $link = $shell.CreateShortcut($Path)
  return ($link.TargetPath -ieq $script:PsExe -and $link.Arguments -like ('*"' + (Join-Path $script:AppDir 'Manager.ps1') + '"*'))
}
function Set-ManagerShortcut($Path, [bool]$Enable, [bool]$Tray) {
  if ((Test-Path -LiteralPath $Path) -and !(Get-OwnShortcut $Path)) { throw 'Shortcut name already belongs to another application.' }
  if (!$Enable) {
    if (Test-Path -LiteralPath $Path) { Remove-Item -LiteralPath $Path -Force }
    return
  }
  $shell = New-Object -ComObject WScript.Shell
  $link = $shell.CreateShortcut($Path)
  $link.TargetPath = $script:PsExe
  $link.Arguments = '-NoProfile -STA -WindowStyle Hidden -File "' + (Join-Path $script:AppDir 'Manager.ps1') + '"'
  if ($Tray) { $link.Arguments += ' -Tray' }
  $link.WorkingDirectory = $script:AppDir
  $link.Description = 'EdgeClinical Scan Manager'
  $link.Save()
}
function Save-ScannerPreferences([string]$DeviceId,[string]$Mode,[bool]$StartAtLogon) {
  if ($DeviceId.Length -gt 2048 -or $Mode -notin @('single','manual','driver')) { throw 'Invalid scanner preference.' }
  Set-ManagerShortcut $script:StartupLink $StartAtLogon $true
  $tmp = $script:PrefFile + '.tmp'
  @{deviceId=$DeviceId;mode=$Mode;startAtLogon=$StartAtLogon} | ConvertTo-Json -Compress | Set-Content -LiteralPath $tmp -Encoding UTF8
  if (Test-Path -LiteralPath $script:PrefFile) { [IO.File]::Replace($tmp,$script:PrefFile,$null) }
  else { [IO.File]::Move($tmp,$script:PrefFile) }
}
function Connect-PreferredScanner([string]$Id) {
  if (!$Id) { return $null }
  $entry = @(Get-WiaScanners | Where-Object { $_.Id -ceq $Id }) | Select-Object -First 1
  if ($null -eq $entry) { throw 'Default scanner is unavailable. Open Scan Manager to select a connected device.' }
  return $entry.Info.Connect()
}
# Driver selection is explicit. Use WIA's own device/source/scan dialog, not
# guessed vendor commands. TIFF mode is experimental; the driver must return
# all pages in one image. Otherwise use manual mode or the vendor's PDF utility.
function Get-WiaImage([string]$DeviceId,[string]$Format) {
  $dialog = New-Object -ComObject WIA.CommonDialog
  if (!$DeviceId) { return $dialog.ShowAcquireImage(1,0,65536,$Format,$true,$true,$false) }
  $dev = Connect-PreferredScanner $DeviceId
  $items = $dialog.ShowSelectItems($dev,0,65536,$true,$true,$false)
  if ($null -eq $items -or $items.Count -eq 0) { return $null }
  return $dialog.ShowTransfer($items.Item(1),$Format,$false)
}
