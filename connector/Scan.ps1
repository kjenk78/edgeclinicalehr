param([Parameter(Mandatory=$true)][string]$Uri)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Common.ps1')
if ($Uri -match '^edgeclinical-scan:settings/?$') {
  & (Join-Path $PSScriptRoot 'Manager.ps1')
  exit
}
if ($Uri -notmatch '^edgeclinical-scan:([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12})/?$') { exit 2 }
$job=$Matches[1].ToLowerInvariant()
$root=$script:InboxDir
$req=Join-Path $root "scan-$job.request"
$cancel=Join-Path $root "scan-$job.cancel"
$manifest=Join-Path $root "scan-$job.json"
$manifestPart=Join-Path $root "scan-$job.json.part"
$lock=Join-Path $root "scan-$job.lock"
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$version=1; $limit=1; $timeout=120
function RequestValid {
  try {
    if (!(Test-Path -LiteralPath $req -PathType Leaf)) { return $false }
    $age=([DateTime]::UtcNow-(Get-Item -LiteralPath $req).LastWriteTimeUtc).TotalSeconds
    return ($age -ge -5 -and $age -lt $timeout)
  } catch { return $false }
}
if (!(RequestValid) -or (Test-Path -LiteralPath $manifest) -or (Test-Path -LiteralPath (Join-Path $root "scan-$job.jpg"))) { exit 3 }
try { $guard=[IO.File]::Open($lock,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None) } catch { exit 4 }
$parts=New-Object 'System.Collections.Generic.List[string]'
$published=New-Object 'System.Collections.Generic.List[string]'
$success=$false
function Add-ImagePages($WiaImage,[int]$Remaining) {
  if ($null -eq $WiaImage) { throw 'Canceled' }
  $data=$WiaImage.FileData
  if ($data.Count -gt 75497472) { throw 'Image exceeds local capture limit' }
  $bytes=[byte[]]$data.BinaryData
  if ($bytes.Length -lt 1 -or $bytes.Length -gt 75497472) { throw 'Invalid captured image' }
  $stream=[IO.MemoryStream]::new($bytes)
  $image=$null
  try {
    $image=[Drawing.Image]::FromStream($stream,$true,$true)
    # A WIA image may contain a TIFF page sequence. Preserve all frames, or fail
    # rather than silently truncate. Some drivers only return a single frame.
    $dimension=[Drawing.Imaging.FrameDimension]::new($image.FrameDimensionsList[0])
    $count=$image.GetFrameCount($dimension)
    if ($count -lt 1 -or $count -gt $Remaining) { throw 'Captured page count exceeds request limit' }
    for ($i=0; $i -lt $count; $i++) {
      if (!(RequestValid)) { throw 'Request expired' }
      [void]$image.SelectActiveFrame($dimension,$i)
      if ([long]$image.Width*[long]$image.Height -gt 40000000) { throw 'Image resolution too large' }
      $index=$parts.Count+1
      $path=Join-Path $root "scan-$job-$index.part"
      if (Test-Path -LiteralPath $path) { throw 'Existing scan file' }
      $parts.Add($path) # cleanup even if encoding fails
      $bitmap=[Drawing.Bitmap]::new($image.Width,$image.Height,[Drawing.Imaging.PixelFormat]::Format24bppRgb)
      try {
        $g=[Drawing.Graphics]::FromImage($bitmap)
        try { $g.Clear([Drawing.Color]::White);$g.DrawImage($image,0,0,$image.Width,$image.Height) } finally {$g.Dispose()}
        $bitmap.Save($path,[Drawing.Imaging.ImageFormat]::Jpeg)
      } finally { $bitmap.Dispose() }
      if ((Get-Item -LiteralPath $path).Length -gt 12582912) { throw 'A page exceeds 12 MB' }
    }
  } finally { if ($null -ne $image) {$image.Dispose()};$stream.Dispose() }
}
try {
  if (!(RequestValid)) { throw 'Request expired' }
  if ((Get-Item -LiteralPath $req).Length -gt 1024) { throw 'Invalid request' }
  $raw=Get-Content -LiteralPath $req -Raw
  if ($raw -match '^\d+$') { $version=1 }
  else {
    $r=$raw | ConvertFrom-Json
    if ($r.v -ne 2 -or $r.remaining -notin @(1,2,3,4,5,6)) { throw 'Invalid request' }
    $version=2;$limit=[int]$r.remaining;$timeout=300
  }
  $prefs=Get-ScannerPreferences
  $mode=$prefs.mode
  if ($version -eq 1 -or $limit -eq 1) {$mode='single'}
  $label=@{single='one page';manual='a manual batch';driver='a driver multipage scan'}[$mode]
  $choice=[Windows.Forms.MessageBox]::Show("Capture $label into the active EdgeClinical request (up to $limit pages)? Verify the document on the scanner. No patient identifiers are sent to the connector.",'EdgeClinical Scan Manager','OKCancel','Question')
  if ($choice -ne [Windows.Forms.DialogResult]::OK) { throw 'Canceled' }
  do {
    if (!(RequestValid)) { throw 'Request expired' }
    $format=$script:JpegFormat
    if ($mode -eq 'driver') { $format=$script:TiffFormat }
    $img=Get-WiaImage $prefs.deviceId $format
    Add-ImagePages $img ($limit-$parts.Count)
    if ($mode -ne 'manual' -or $parts.Count -ge $limit) { break }
    $more=[Windows.Forms.MessageBox]::Show("Captured $($parts.Count) page(s). Place the next page or the reverse side on the scanner. Capture another page?",'EdgeClinical Scan Manager','YesNo','Question')
  } while ($more -eq [Windows.Forms.DialogResult]::Yes)
  if (!(RequestValid) -or $parts.Count -lt 1) { throw 'Request expired or empty' }
  # Publish exact request-bound page names, then an atomic manifest. If the
  # chart was closed during acquisition, discard unpublished data instead.
  for ($i=0;$i -lt $parts.Count;$i++) {
    if (!(RequestValid)) { throw 'Request expired' }
    $name=if ($version -eq 1) {"scan-$job.jpg"} else {"scan-$job-$($i+1).jpg"}
    $path=Join-Path $root $name
    [IO.File]::Move($parts[$i],$path)
    $published.Add($path)
  }
  if (!(RequestValid)) { throw 'Request expired' }
  if ($version -eq 2) {
    @{v=2;count=$published.Count} | ConvertTo-Json -Compress | Set-Content -LiteralPath $manifestPart -Encoding Ascii
    [IO.File]::Move($manifestPart,$manifest)
  }
  $success=$true
  # Normal browser completion removes the request marker. Clear only this job's
  # artifacts when it is revoked or expires, even if the browser closed.
  while (RequestValid) { Start-Sleep -Milliseconds 500 }
  foreach ($p in $published) { Remove-Item -LiteralPath $p -Force -ErrorAction SilentlyContinue }
  Remove-Item -LiteralPath $manifest,$req -Force -ErrorAction SilentlyContinue
} catch {
  if (RequestValid) { [IO.File]::WriteAllText($cancel,'Canceled or unable to scan') }
  if ($_.Exception.Message -ne 'Canceled') { [Windows.Forms.MessageBox]::Show('Scan did not complete. Confirm the selected device and driver. For multipage or duplex problems, choose manual batch or scan using the manufacturer software and Add scanned file.','EdgeClinical Scan Manager','OK','Warning') | Out-Null }
} finally {
  foreach ($p in $parts) { Remove-Item -LiteralPath $p -Force -ErrorAction SilentlyContinue }
  if (!$success) {
    foreach ($p in $published) { Remove-Item -LiteralPath $p -Force -ErrorAction SilentlyContinue }
    Remove-Item -LiteralPath $manifestPart -Force -ErrorAction SilentlyContinue
  }
  $guard.Dispose()
  Remove-Item -LiteralPath $lock -Force -ErrorAction SilentlyContinue
}
