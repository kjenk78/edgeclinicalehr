LEGACY SOURCE PACKAGE — DO NOT DISTRIBUTE FOR CLINICAL INSTALLATION

EdgeClinical Scan Manager 1.1.0 — update 2026.12.20.2, Windows 11
================================================================
Scans paper documents, IDs and insurance cards straight into a patient's
chart in EdgeClinical EHR. Requires Windows PowerShell 5.1, Windows Forms, the scanner
manufacturer WIA driver, and Chrome or Edge. No extra service credentials,
elevation, network listener or background document capture.

Install or upgrade:
1. Exit any older Scan Manager from the Windows notification area.
2. For historical reference: this ZIP used Setup.cmd. Do not run it without IT review and approval; use the signed native installer instead. This opens the setup
   confirmation, installs the per-user protocol/Start menu shortcut and
   launches Scan Manager. Windows policy still applies.
3. In Scan Manager, Refresh to discover WIA scanners, choose a default
   scanner (or Ask each time), Test connection, choose a preferred capture
   mode, and Save preferences. Optional launch at Windows sign-in starts a
   preferences-only tray icon. It does not automatically scan or upload.
4. In EdgeClinical Settings > Devices & scanners, Connect ScanInbox folder:
   %LOCALAPPDATA%\EdgeClinical\ScanInbox. Select the dedicated directory,
   not a shared or synced folder. Reconnect after a browser reload.

Scanning:
5. Open Documents in the patient's chart. Select Scan ID, Scan Insurance
   Card, or Scan Document and its category. Connect the inbox. Select Scan
   document, then Open scanner and confirm the native request.
6. Single page returns one page. Manual batch lets you turn over ID cards or
   replace pages and capture up to six sides. Driver multipage/duplex requests
   TIFF through WIA; if the manufacturer driver exposes duplex/feeder settings
   and returns a multi-frame image, all returned pages are split into JPEGs.
   This mode is experimental. Verify both sides and page count. Some drivers
   expose only one page through WIA; never assume that a batch is complete.
   Use manual batch or the vendor utility and Add scanned file (PDF/JPEG/PNG)
   for those devices, TWAIN-only scanners or incompatible drivers.
7. Review the page sequence and final compressed file, verify the patient and
   label, and confirm save. Final documents must be no larger than 600 KB.
   Browser removes job files after reading. Native process also attempts job
   cleanup on cancel, completion or expiration. Abrupt power loss/process
   termination can leave residual scan files; delete any leftovers in the
   ScanInbox folder. Use an encrypted workstation; never sync, share or
   redirect the scan folder.
8. To uninstall, exit the tray app and run the installed Uninstall.ps1.
   Delete any leftover files in the ScanInbox folder.

This is the legacy source package, retired from the EHR download route. Do not alter PowerShell execution policy or unblock scripts to install it. Use the approved signed native setup when available; see connector/native/RELEASE.md.

Device preferences remain on the individual Windows user profile, NOT on
the EHR server. The native job carries only a random UUID and page limit.
No patient name, date of birth, clinic identifier, cloud token or password
is passed to the manager. A recent browser request marker and native
confirmation are mandatory for any scan.
