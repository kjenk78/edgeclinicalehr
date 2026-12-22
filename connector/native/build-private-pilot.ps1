# Local private test build only. Never run in CI, on a public release runner,
# or on a workstation processing patient records. No private key is exported.
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][switch]$PilotOnly,
  [Parameter(Mandatory=$true)][string]$SignToolPath,
  [string]$InnoCompilerPath = (Join-Path ${env:ProgramFiles(x86)} 'Inno Setup 6\ISCC.exe')
)
$ErrorActionPreference = 'Stop'
if (!$PilotOnly -or !$env:LOCALAPPDATA -or $env:CI -or $env:GITHUB_ACTIONS) {
  throw 'Local, IT-approved fictional-data Windows pilot only.'
}
if ($PSVersionTable.PSEdition -ne 'Desktop') { throw 'Use Windows PowerShell 5.1.' }
$signTool = (Resolve-Path -LiteralPath $SignToolPath).Path
$iscc = (Resolve-Path -LiteralPath $InnoCompilerPath).Path
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
foreach ($tool in @($signTool, $iscc, $csc)) {
  if (!(Test-Path -LiteralPath $tool -PathType Leaf)) { throw "Missing approved build tool: $tool" }
  if ((Get-AuthenticodeSignature -LiteralPath $tool).Status -ne 'Valid') {
    throw "Build tool signature is not valid: $tool. Contact IT."
  }
}
if ((Get-AuthenticodeSignature -LiteralPath $signTool).SignerCertificate.Subject -notmatch 'Microsoft Corporation') {
  throw 'SignTool must be the signed Microsoft Windows SDK executable.'
}
Write-Host 'Use only a reviewed source checkout and IT-approved Microsoft SDK / Inno Setup tools.'
Write-Host 'This makes a short-lived PRIVATE test certificate. No public trust and no PHI.'
if ((Read-Host 'Type PRIVATE PILOT to continue') -cne 'PRIVATE PILOT') { throw 'Canceled.' }

# Separate output from the public release build. Do not place the result in dist/downloads.
$build = Join-Path $env:LOCALAPPDATA ('EdgeClinical\PrivatePilotBuild\' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $build -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $build 'bin'),(Join-Path $build 'artifacts') | Out-Null
foreach ($name in @('ScanManager.cs','ScanManager.iss','PILOT.txt')) {
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $build
}
Add-Content -LiteralPath (Join-Path $build 'PILOT.txt') -Value 'PRIVATE SELF-SIGNED PILOT ONLY. Not approved for public distribution or real patient records.'
$cert = New-SelfSignedCertificate -Type CodeSigningCert -Subject 'CN=EdgeClinical Private Scanner Pilot' `
  -CertStoreLocation 'Cert:\CurrentUser\My' -KeyAlgorithm RSA -KeyLength 3072 `
  -HashAlgorithm SHA256 -KeyExportPolicy NonExportable -Provider 'Microsoft Software Key Storage Provider' `
  -NotAfter (Get-Date).AddDays(30)
$thumb = $cert.Thumbprint
$cer = Join-Path $build 'EdgeClinical_Private_Pilot_Public.cer'
Export-Certificate -Cert $cert -FilePath $cer -Type CERT | Out-Null
Write-Host "Public certificate: $cer"
Write-Host "Certificate thumbprint: $thumb"
Write-Host "Expires: $($cert.NotAfter)"
Write-Host 'Do not send or export the private key. Do not install this certificate on other workstations.'
Write-Host 'Have IT inspect the public certificate and explicitly approve importing ONLY this certificate'
Write-Host 'to the current test user Trusted Root Certification Authorities store (not Local Computer).'
Write-Host 'If organization policy prohibits custom trust, stop. Do not bypass any Windows protections.'
Write-Host 'Once approved, use certmgr.msc to import the displayed .cer into Current User Trusted Root.'
if ((Read-Host 'After IT approval/import, type the displayed certificate thumbprint') -cne $thumb) {
  throw 'Canceled; remove this pilot certificate from the personal store if not using it.'
}
$root = Get-Item -LiteralPath "Cert:\CurrentUser\Root\$thumb" -ErrorAction Stop
if ($root.Thumbprint -cne $thumb -or $root.Subject -cne $cert.Subject) { throw 'Unexpected trust certificate.' }

Push-Location $build
try {
  & $csc /nologo /target:winexe /platform:x86 /optimize+ /warn:4 /out:bin\EdgeClinicalScanManager.exe /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll /reference:Microsoft.CSharp.dll ScanManager.cs
  if ($LASTEXITCODE -ne 0) { throw 'Application compilation failed.' }
  $payload = (Resolve-Path bin\EdgeClinicalScanManager.exe).Path
  & $signTool sign /s My /sha1 $thumb /fd SHA256 $payload
  if ($LASTEXITCODE -ne 0) { throw 'Pilot application signing failed.' }
  function Assert-PilotSignature([string]$path) {
    $sig = Get-AuthenticodeSignature -LiteralPath $path
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Thumbprint -cne $thumb) {
      throw "Invalid or unexpected pilot signer: $path"
    }
    & $signTool verify /pa $path
    if ($LASTEXITCODE -ne 0) { throw "Windows signature verification failed: $path" }
  }
  Assert-PilotSignature $payload
  $test = Start-Process -FilePath $payload -ArgumentList '--self-test' -Wait -PassThru
  if ($test.ExitCode -ne 0) { throw 'Native protocol self-test failed.' }
  # Inno callback receives a quoted filename ($f); $q quotes SignTool's path.
  # The dedicated fresh directory also prevents reuse of a previously signed uninstaller.
  $command = ('$q' + $signTool + '$q sign /s My /sha1 ' + $thumb + ' /fd SHA256 $f')
  & $iscc '/DReleaseSigning' ('/Sedgeclinical=' + $command) '/FEdgeClinical_Scan_Manager_Private_Pilot_Setup' ScanManager.iss
  if ($LASTEXITCODE -ne 0) { throw 'Private pilot setup compilation failed.' }
  $setup = (Resolve-Path artifacts\EdgeClinical_Scan_Manager_Private_Pilot_Setup.exe).Path
  Assert-PilotSignature $setup
  $hash = (Get-FileHash -LiteralPath $setup -Algorithm SHA256).Hash
  [pscustomobject]@{Installer=$setup;SHA256=$hash;PilotCertificateThumbprint=$thumb;Expires=$cert.NotAfter} | Format-List
  Write-Host 'PRIVATE TEST ONLY. No timestamp/public trust; do not deploy to Cloud Run.'
  Write-Host 'Verify the installed application AND uninstaller after installation.'
  Write-Host 'See PRIVATE-PILOT.md for fictional scanner tests and certificate removal.'
} finally {
  Pop-Location
}
