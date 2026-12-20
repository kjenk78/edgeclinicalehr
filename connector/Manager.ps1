param([switch]$Tray)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Common.ps1')
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
# Manager is a preferences UI, not a listener; only a deliberate chart request scans.
$mutex = [Threading.Mutex]::new($false, 'Local\EdgeClinicalScanManager')
if (!$mutex.WaitOne(0)) {
  if (!$Tray) { [Windows.Forms.MessageBox]::Show('Scan Manager is already running. Open it from the notification area.','EdgeClinical Scan Manager') | Out-Null }
  $mutex.Dispose(); exit
}
$form = New-Object Windows.Forms.Form
$form.Text = 'EdgeClinical Scan Manager'
$form.ClientSize = [Drawing.Size]::new(535,405)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.Font = [Drawing.Font]::new('Segoe UI',10)
$form.BackColor = [Drawing.Color]::White
function Label([string]$Text,[int]$X,[int]$Y,[int]$W,[int]$H) {
  $c=New-Object Windows.Forms.Label; $c.Text=$Text; $c.SetBounds($X,$Y,$W,$H); $form.Controls.Add($c); return $c
}
function Button([string]$Text,[int]$X,[int]$Y,[int]$W,[int]$H) {
  $c=New-Object Windows.Forms.Button; $c.Text=$Text; $c.SetBounds($X,$Y,$W,$H); $form.Controls.Add($c); return $c
}
$title=Label 'Scanner setup' 20 14 495 33
$title.Font=[Drawing.Font]::new('Segoe UI',19,[Drawing.FontStyle]::Bold)
$title.ForeColor=[Drawing.Color]::FromArgb(22,86,82)
$null=Label 'Choose a scanner for this Windows account. No patient information is stored in preferences.' 22 58 490 43
$null=Label 'Default scanner' 22 110 490 23
$deviceBox=New-Object Windows.Forms.ComboBox; $deviceBox.DropDownStyle='DropDownList'; $deviceBox.SetBounds(22,135,375,30); $form.Controls.Add($deviceBox)
$refresh=Button 'Refresh' 409 134 104 31
$test=Button 'Test connection' 22 174 145 34
$status=Label 'Checking devices...' 180 177 333 42
$null=Label 'Preferred capture mode' 22 224 490 21
$modeBox=New-Object Windows.Forms.ComboBox; $modeBox.DropDownStyle='DropDownList'; $modeBox.SetBounds(22,247,490,30)
$modeBox.Items.AddRange([object[]]@('Single page','Manual batch (up to six pages)','Driver multipage / duplex (experimental)'))
$form.Controls.Add($modeBox)
$start=New-Object Windows.Forms.CheckBox; $start.Text='Start Scan Manager in the notification area at Windows sign-in'; $start.SetBounds(22,285,490,28); $form.Controls.Add($start)
$note=Label 'Use the browser to start a scan and confirm its patient and label. For unsupported feeder/duplex drivers, use the scanner software and Add scanned file.' 22 318 490 47
$note.ForeColor=[Drawing.Color]::DimGray
$save=Button 'Save preferences' 22 370 164 31
$close=Button 'Hide' 410 370 103 31
$prefs=Get-ScannerPreferences
$modeBox.SelectedIndex = [Array]::IndexOf([object[]]@('single','manual','driver'),$prefs.mode)
$start.Checked = $prefs.startAtLogon -and (Get-OwnShortcut $script:StartupLink)
$script:deviceRows=@()
function Reload-Devices {
  $oldId=$prefs.deviceId
  if ($deviceBox.SelectedIndex -gt 0 -and $deviceBox.SelectedIndex -le $script:deviceRows.Count) { $oldId=$script:deviceRows[$deviceBox.SelectedIndex-1].Id }
  $deviceBox.Items.Clear()
  [void]$deviceBox.Items.Add('Ask which scanner each time')
  try {
    $script:deviceRows=@(Get-WiaScanners)
    foreach ($row in $script:deviceRows) { [void]$deviceBox.Items.Add($row.Name) }
    $deviceBox.SelectedIndex=0
    $found=$false
    for ($i=0;$i -lt $script:deviceRows.Count;$i++) { if ($script:deviceRows[$i].Id -ceq $oldId) { $deviceBox.SelectedIndex=$i+1; $found=$true; break } }
    if ($oldId -and !$found) { $status.Text='Saved scanner unavailable. Select another.' }
    elseif ($script:deviceRows.Count) { $status.Text=('{0} WIA scanner(s) found.' -f $script:deviceRows.Count) }
    else { $status.Text='No WIA scanner detected. Check its driver.' }
  } catch { $script:deviceRows=@(); $deviceBox.SelectedIndex=0; $status.Text='WIA unavailable. Verify the manufacturer driver.' }
}
$refresh.Add_Click({Reload-Devices})
$test.Add_Click({
  try {
    if ($deviceBox.SelectedIndex -lt 1) { $status.Text='Choose a scanner to test its connection.'; return }
    $dev=$script:deviceRows[$deviceBox.SelectedIndex-1].Info.Connect()
    if ($null -eq $dev) { throw 'Unavailable' }
    $status.Text='Device connected. Test actual capture in the EHR with a blank page.'
  } catch { $status.Text='Could not connect. Check power, cable/network and driver.' }
})
$save.Add_Click({
  try {
    $chosen=''
    if ($deviceBox.SelectedIndex -gt 0) { $chosen=$script:deviceRows[$deviceBox.SelectedIndex-1].Id }
    $mode=@('single','manual','driver')[$modeBox.SelectedIndex]
    Save-ScannerPreferences $chosen $mode $start.Checked
    $prefs.deviceId=$chosen
    $status.Text='Preferences saved for this Windows account.'
  } catch { $status.Text='Could not save settings. Ask your IT administrator.' }
})
$trayIcon=New-Object Windows.Forms.NotifyIcon
$trayIcon.Icon=[Drawing.SystemIcons]::Information
$trayIcon.Text='EdgeClinical Scan Manager'
$trayIcon.Visible=$true
$menu=New-Object Windows.Forms.ContextMenuStrip
$openItem=$menu.Items.Add('Open Scan Manager')
$exitItem=$menu.Items.Add('Exit')
$trayIcon.ContextMenuStrip=$menu
$openForm={Reload-Devices; $form.Show(); $form.WindowState='Normal'; $form.Activate()}
$openItem.Add_Click($openForm)
$trayIcon.Add_DoubleClick($openForm)
$close.Add_Click({$form.Hide()})
$script:exiting=$false
$form.Add_FormClosing({param($sender,$e) if (!$script:exiting) {$e.Cancel=$true;$form.Hide()}})
$exitItem.Add_Click({$script:exiting=$true;$form.Close();[Windows.Forms.Application]::ExitThread()})
try {
  Reload-Devices
  if (!$Tray) {$form.Show()}
  [Windows.Forms.Application]::Run()
} finally {
  $trayIcon.Visible=$false; $trayIcon.Dispose(); $form.Dispose(); $mutex.ReleaseMutex();$mutex.Dispose()
}
