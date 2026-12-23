# Creates an unsigned MSIX for Partner Center, NOT a sideload installer.
# CI defaults use a non-production identity; no certificates are created or imported.
[CmdletBinding()]
param(
  [string]$PackageName='EdgeClinical.ScanManager.Test',
  [string]$Publisher='CN=EdgeClinical Scanner CI Test',
  [string]$PublisherDisplayName='EdgeClinical Test',
  [string]$Version='2.0.0.0',
  [string]$MakeAppxPath,
  [switch]$StoreSubmission
)
$ErrorActionPreference='Stop'
if ($PackageName -notmatch '^[A-Za-z0-9][A-Za-z0-9.-]{2,49}$') { throw 'Invalid Partner Center Package/Identity/Name.' }
if ($Publisher -notmatch '^CN=.{1,250}$' -or $Publisher -match '[\r\n]' -or $Publisher -match '(?i)311729368913984317654407730594956997722') { throw 'Use the exact Partner Center Publisher DN, not an unsigned-test OID.' }
[void][System.Security.Cryptography.X509Certificates.X500DistinguishedName]::new($Publisher)
if ([string]::IsNullOrWhiteSpace($PublisherDisplayName) -or $PublisherDisplayName.Length -gt 256 -or $PublisherDisplayName -match '[\r\n]') { throw 'Invalid publisher display name.' }
if ($Version -notmatch '^\d{1,5}\.\d{1,5}\.\d{1,5}\.0$' -or @($Version.Split('.') | Where-Object { [int]$_ -gt 65535 }).Count -gt 0 -or [int]($Version.Split('.')[0]) -eq 0) { throw 'Use a four-part Store version (last field zero).'; }
if ($StoreSubmission -and ($PackageName -eq 'EdgeClinical.ScanManager.Test' -or $Publisher -eq 'CN=EdgeClinical Scanner CI Test' -or $PublisherDisplayName -eq 'EdgeClinical Test')) { throw 'Verified Partner Center identity required for Store submission.' }
if (!$StoreSubmission -and ($PackageName -ne 'EdgeClinical.ScanManager.Test' -or $Publisher -ne 'CN=EdgeClinical Scanner CI Test' -or $PublisherDisplayName -ne 'EdgeClinical Test')) { throw 'CI build must use the test identity. Use StoreSubmission on an approved release.' }
$csc=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (!(Test-Path -LiteralPath $csc -PathType Leaf)) { throw 'Windows .NET Framework SDK/compiler is required.' }
if (!$MakeAppxPath) {
  $kit=Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'
  $MakeAppxPath=Get-ChildItem -LiteralPath $kit -Directory | Where-Object {$_.Name -match '^10\.\d+\.\d+\.\d+$'} | Sort-Object {[version]$_.Name} -Descending | ForEach-Object {Join-Path $_.FullName 'x64\makeappx.exe'} | Where-Object {Test-Path -LiteralPath $_ -PathType Leaf} | Select-Object -First 1
}
if (!$MakeAppxPath -or !(Test-Path -LiteralPath $MakeAppxPath -PathType Leaf)) { throw 'Install the official Windows SDK MakeAppx tool.' }
foreach ($tool in @($csc,$MakeAppxPath)) {
  if ((Get-AuthenticodeSignature -LiteralPath $tool).Status -ne 'Valid') { throw "Unverified SDK build tool: $tool" }
}
$native=Split-Path $PSScriptRoot -Parent
$staging=Join-Path ([IO.Path]::GetTempPath()) ('EdgeClinical-MSIX-'+[Guid]::NewGuid().ToString('N'))
$unpacked=Join-Path ([IO.Path]::GetTempPath()) ('EdgeClinical-MSIX-verify-'+[Guid]::NewGuid().ToString('N'))
$output=Join-Path $native 'msix-artifacts'
New-Item -ItemType Directory -Path $staging,$output -Force | Out-Null
try {
  $assets=Join-Path $staging 'Assets'
  New-Item -ItemType Directory -Path $assets | Out-Null
  $exe=Join-Path $staging 'EdgeClinicalScanManager.exe'
  & $csc /nologo /target:winexe /platform:x86 /optimize+ /warn:4 /define:STORE_PACKAGE "/out:$exe" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll /reference:Microsoft.CSharp.dll (Join-Path $native 'ScanManager.cs')
  if ($LASTEXITCODE -ne 0) { throw 'Store-native application compilation failed.' }
  $self=Start-Process -FilePath $exe -ArgumentList '--self-test' -Wait -PassThru
  if ($self.ExitCode -ne 0) { throw 'Store-native protocol self-test failed.' }
  # Generate original high-contrast scanner glyphs at required Store asset sizes.
  Add-Type -AssemblyName System.Drawing
  foreach ($size in @(44,50,150)) {
    $name = switch($size) {44{'Square44x44Logo.png'} 50{'StoreLogo.png'} 150{'Square150x150Logo.png'}}
    $bitmap=[System.Drawing.Bitmap]::new($size,$size)
    $g=[System.Drawing.Graphics]::FromImage($bitmap)
    $pen=[System.Drawing.Pen]::new([System.Drawing.Color]::White,[single]($size/18))
    $paper=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(126,220,217))
    try {
      $g.Clear([System.Drawing.Color]::FromArgb(18,60,88))
      $g.SmoothingMode=[System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
      $g.FillRectangle($paper,[single]($size*.32),[single]($size*.18),[single]($size*.36),[single]($size*.32))
      $g.DrawRectangle($pen,[single]($size*.18),[single]($size*.42),[single]($size*.64),[single]($size*.36))
      $g.DrawLine($pen,[single]($size*.30),[single]($size*.60),[single]($size*.70),[single]($size*.60))
      $bitmap.Save((Join-Path $assets $name),[System.Drawing.Imaging.ImageFormat]::Png)
    } finally { $paper.Dispose();$pen.Dispose();$g.Dispose();$bitmap.Dispose() }
  }
  [xml]$manifest=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'AppxManifest.template.xml') -Raw
  $ns=New-Object System.Xml.XmlNamespaceManager($manifest.NameTable)
  $ns.AddNamespace('f','http://schemas.microsoft.com/appx/manifest/foundation/windows10')
  $identity=$manifest.SelectSingleNode('/f:Package/f:Identity',$ns)
  $identity.SetAttribute('Name',$PackageName)
  $identity.SetAttribute('Publisher',$Publisher)
  $identity.SetAttribute('Version',$Version)
  $manifest.SelectSingleNode('/f:Package/f:Properties/f:PublisherDisplayName',$ns).InnerText=$PublisherDisplayName
  $manifest.Save((Join-Path $staging 'AppxManifest.xml'))
  Copy-Item -LiteralPath (Join-Path $native 'PILOT.txt') -Destination $staging
  $fileName=if($StoreSubmission){"EdgeClinical_Scan_Manager_${Version}_x86.msix"}else{"EdgeClinical_Scan_Manager_TEST_IDENTITY_${Version}_x86.msix"}
  $package=Join-Path $output $fileName
  & $MakeAppxPath pack /d $staging /p $package /o
  if ($LASTEXITCODE -ne 0) { throw 'MSIX packaging/schema validation failed.' }
  & $MakeAppxPath unpack /p $package /d $unpacked /o
  if ($LASTEXITCODE -ne 0) { throw 'MSIX unpack verification failed.' }
  foreach($path in @('AppxManifest.xml','EdgeClinicalScanManager.exe','Assets\StoreLogo.png','Assets\Square44x44Logo.png','Assets\Square150x150Logo.png')){
    if (!(Test-Path -LiteralPath (Join-Path $unpacked $path) -PathType Leaf)) { throw "Required package file missing: $path" }
    if ((Get-FileHash -LiteralPath (Join-Path $unpacked $path)).Hash -ne (Get-FileHash -LiteralPath (Join-Path $staging $path)).Hash) { throw "Package content mismatch: $path" }
  }
  $digest=(Get-FileHash -LiteralPath $package -Algorithm SHA256).Hash
  [pscustomobject]@{Package=$fileName;SHA256=$digest;Identity=$PackageName;Publisher=$Publisher;PublisherDisplayName=$PublisherDisplayName;Version=$Version;Architecture='x86';StoreSubmission=[bool]$StoreSubmission;Signed=$false;Verification='compile, self-test, pack, unpack, hash; no installed package/hardware test'} | ConvertTo-Json | Set-Content -LiteralPath ($package+'.json') -Encoding UTF8
  Write-Host "Unsigned package: $package"
  Write-Host "SHA256: $digest"
  if ($StoreSubmission) { Write-Host 'Partner Center upload only. Microsoft signs after certification.' } else { Write-Host 'Test identity. Do not install, publish, or submit.' }
} finally {
  foreach($dir in @($staging,$unpacked)){if(Test-Path -LiteralPath $dir){Remove-Item -LiteralPath $dir -Recurse -Force}}
}
