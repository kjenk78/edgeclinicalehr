param([Parameter(Mandatory=$true)][string]$Uri)
$ErrorActionPreference = 'Stop'
if ($Uri -notmatch '^edgeclinical-scan:([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12})/?$') { exit 2 }
$job = $Matches[1].ToLowerInvariant()
$root = Join-Path $env:LOCALAPPDATA 'EdgeClinical\ScanInbox'
$req = Join-Path $root "scan-$job.request"
$out = Join-Path $root "scan-$job.jpg"
$tmp = Join-Path $root "scan-$job.part"
$cancel = Join-Path $root "scan-$job.cancel"
$lock = Join-Path $root "scan-$job.lock"
Add-Type -AssemblyName System.Windows.Forms
function RequestValid {
  if (!(Test-Path -LiteralPath $req -PathType Leaf)) { return $false }
  $age = ([DateTime]::UtcNow - (Get-Item -LiteralPath $req).LastWriteTimeUtc).TotalSeconds
  return ($age -ge -5 -and $age -lt 120)
}
# Only scan for a currently armed browser request, and never overwrite a result.
if (!(RequestValid) -or (Test-Path -LiteralPath $out)) { exit 3 }
try { $guard = [IO.File]::Open($lock,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None) } catch { exit 4 }
try {
  $choice = [Windows.Forms.MessageBox]::Show('Scan one page into the active EdgeClinical request? Verify the document on the scanner. No patient information is sent by this connector.', 'EdgeClinical Scan Connector','OKCancel','Question')
  if ($choice -ne [Windows.Forms.DialogResult]::OK) { throw 'Canceled' }
  if (!(RequestValid)) { throw 'Request expired' }
  $wia = New-Object -ComObject WIA.CommonDialog
  # Scanner device, unspecified intent, maximum quality, JPEG, always show
  # the manufacturer/Windows dialog, return null rather than error on cancel.
  $image = $wia.ShowAcquireImage(1,0,65536,'{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}', $true,$true,$false)
  if ($null -eq $image) { throw 'Canceled' }
  if (!(RequestValid)) { throw 'Request expired' }
  # Some drivers ignore the requested format: convert before returning.
  if ($image.FormatID -ne '{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}') {
    $proc = New-Object -ComObject WIA.ImageProcess
    $proc.Filters.Add($proc.FilterInfos.Item('Convert').FilterID)
    $proc.Filters.Item(1).Properties.Item('FormatID').Value = '{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}'
    $image = $proc.Apply($image)
  }
  $image.SaveFile($tmp)
  if (!(RequestValid) -or (Get-Item -LiteralPath $tmp).Length -gt 12582912) { throw 'Request expired or scan exceeds 12 MB' }
  [IO.File]::Move($tmp,$out)
} catch {
  if (RequestValid) { [IO.File]::WriteAllText($cancel,'Canceled or unable to scan') }
  if ($_.Exception.Message -ne 'Canceled') { [Windows.Forms.MessageBox]::Show('The scan did not complete. Confirm the scanner driver is installed, or use the scanner software and Add scanned file.','EdgeClinical Scan Connector','OK','Warning') | Out-Null }
} finally {
  if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }
  $guard.Dispose()
  Remove-Item -LiteralPath $lock -Force -ErrorAction SilentlyContinue
}
