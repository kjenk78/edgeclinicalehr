# Windows build tooling only; never runs on an installed clinic workstation.
param([switch]$SignedRelease, [string]$SigningCommand)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$csc = Join-Path $framework 'csc.exe'
if (!(Test-Path $csc)) { throw 'Windows .NET Framework compiler not found.' }
New-Item -ItemType Directory -Force bin,artifacts | Out-Null
if (!$SignedRelease) {
& $csc /nologo /target:winexe /platform:x86 /optimize+ /warn:4 /out:bin\EdgeClinicalScanManager.exe /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll /reference:Microsoft.CSharp.dll ScanManager.cs
if ($LASTEXITCODE -ne 0) { throw 'Native application compilation failed.' }
} elseif (!(Test-Path bin\EdgeClinicalScanManager.exe)) { throw 'Build then sign the payload before release compilation.' }
$p = Start-Process -FilePath (Resolve-Path bin\EdgeClinicalScanManager.exe) -ArgumentList '--self-test' -Wait -PassThru
if ($p.ExitCode -ne 0) { throw "Native protocol self-test failed: $($p.ExitCode)" }
$iscc = Join-Path ${env:ProgramFiles(x86)} 'Inno Setup 6\ISCC.exe'
if (!(Test-Path $iscc)) { throw 'Install Inno Setup 6 from the approved publisher before building.' }
if ($SignedRelease) {
  if (!$SigningCommand) { throw 'Provide an approved signing command for Inno Setup; use $f for its quoted file parameter.' }
  $sig = Get-AuthenticodeSignature bin\EdgeClinicalScanManager.exe
  # The caller may use the two-step signing path described in RELEASE.md instead.
  if ($sig.Status -ne 'Valid') { throw 'Native payload must be signed first. Follow RELEASE.md.' }
  & $iscc '/DReleaseSigning' ("/Sedgeclinical="+$SigningCommand) ScanManager.iss
} else {
  & $iscc ScanManager.iss
}
if ($LASTEXITCODE -ne 0) { throw 'Setup compilation failed.' }
if ($SignedRelease -and (Get-AuthenticodeSignature artifacts\EdgeClinical_Scan_Manager_Setup.exe).Status -ne 'Valid') { throw 'Setup signature verification failed.' }
Get-FileHash artifacts\EdgeClinical_Scan_Manager_Setup.exe -Algorithm SHA256
