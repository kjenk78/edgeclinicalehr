# Verification helper; run on approved Windows build/test machine only.
# It reads signatures and computes digests; it does not create certificates,
# alter trust, enable execution permissions, or approve clinical use.
param(
  [Parameter(Mandatory=$true)][string[]]$Path,
  [Parameter(Mandatory=$true)][string]$ExpectedPublisherSubject
)
$ErrorActionPreference='Stop'
if ([string]::IsNullOrWhiteSpace($ExpectedPublisherSubject)) { throw 'Provide independently verified signer subject.' }
foreach($p in $Path){
  $item=Get-Item -LiteralPath $p -ErrorAction Stop
  if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw "Expected a regular local executable: $p"}
  $sig=Get-AuthenticodeSignature -LiteralPath $item.FullName
  if($sig.Status -ne 'Valid' -or !$sig.SignerCertificate){throw "Signature is not valid: $p"}
  if($sig.SignerCertificate.Subject -cne $ExpectedPublisherSubject){throw "Unexpected publisher: $p"}
  if(!$sig.TimeStamperCertificate){throw "Trusted timestamp required: $p"}
  $hash=Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256
  [pscustomobject]@{File=$item.FullName;Signer=$sig.SignerCertificate.Subject;SHA256=$hash.Hash;SignatureStatus=$sig.Status;TimestampSigner=$sig.TimeStamperCertificate.Subject}
}
Write-Host 'Signature verification completed. Physical-device and clinical acceptance remain independently required.'
