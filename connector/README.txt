EdgeClinical Scan Connector 1.0.0 - development pilot, Windows 11
================================================================
This unsigned, source-based package is intended for IT review and testing with
fictional material. Do not disable execution policy or other security controls.
Clinic IT must approve, sign and distribute scripts under its normal policy,
verify local folder ACLs and encrypted storage, and install the manufacturer's
WIA driver. Windows PowerShell 5.1 and Windows Forms are required. No admin
privileges or server credentials are requested. No network listener is created.

1. Extract the ZIP; after review, run Install.ps1 as the intended Windows user.
2. In EdgeClinical, use Settings > Devices & scanners, or the scan dialog, to
   select the dedicated %LOCALAPPDATA%\EdgeClinical\ScanInbox folder in Chrome
   or Edge. Reconnect after browser reload.
3. On a fictional patient, select Scan ID, Scan Insurance Card, or Scan Document.
   Select a document label for Scan Document, connect the dedicated folder,
   then select Scan page and Open Windows scanner. Accept the native prompt,
   select the compatible WIA device and capture one page.
4. Review, add additional image pages if needed, verify the final file and save.
   The browser removes each successful temporary capture after reading it.
5. If interrupted, inspect the dedicated inbox for residual scan files. IT must
   securely remove them under the clinic's approved retention and media policy.
   Do not share or sync this folder. Do not use this connector with actual
   patient records until physical device and security testing are complete.
6. For incompatible TWAIN-only, ScanSnap and other proprietary drivers, use
   the vendor scanning application and Add scanned file. Files saved by vendor
   software are not automatically deleted. Use approved protected storage.
7. Uninstall.ps1 removes only the matching user protocol registration; IT
   should securely remove the reviewed connector files and leftover scans.

The connector does not store patient names, DOBs, clinic IDs, auth tokens or
credentials. The protocol passes a one-time random job ID, checks a matching
recent request marker, asks for local confirmation and writes a matching JPEG.
The browser reads only that exact result. It never auto-files a random document.
