# Scan Manager 2.0 — clinic acceptance and release checklist

## Signing decision (one-time enrollment)
Choose the organization's approved publicly trusted Authenticode route.
- Microsoft Azure Artifact Signing Basic, Public Trust: identity validation and certificate profile; separate from Google Cloud hosting. See https://learn.microsoft.com/azure/artifact-signing/quickstart and https://learn.microsoft.com/azure/trusted-signing/how-to-signing-integrations. No EHR data or patient records go to the signing service.
- Google Cloud HSM/CNG Provider + a publicly trusted external code-signing CA: see https://docs.cloud.google.com/kms/docs/reference/cng-signtool. Google Cloud Certificate Authority Service is private PKI, not a substitute for public Windows publisher trust. Obtain the appropriate certificate and approved signing configuration first.
- Never share or commit a private signing key, PFX password, or service credential. Use approved least-privilege signing access only for reviewed releases; no signing secrets in PR builds.

## Signed candidate (release operator)
Record the full Git commit, Windows build run, verified organization signer and SHA-256 of the final signed EXE.
1. Build the reviewed code on an approved Windows build machine. Sign the native payload and compile/sign Inno setup and its uninstaller through the approved service, following RELEASE.md.
2. Run verify-release.ps1 with the native payload and setup path and the expected certificate Subject (from independently validated publisher identity). Require valid signatures and timestamp certificates. The helper also returns the final digest. Verify publisher and trust chain on a clean supported Windows workstation. Never import an unverified certificate or override SmartScreen or execution policy.
3. On a clean Windows test account, install the signed package, verify the installed EXE and installed uninstaller signatures with the same helper, run the installation and uninstall checklist in RELEASE.md, and test upgrade from a legacy manager if applicable.
4. Supply only the approved signed binary/digest to the Cloud Run release. The unsigned CI build is not the production release.

## Physical device acceptance (clinic staff)
Use only an approved signed candidate in a test clinic, separate from patient work. Create a patient called Scanner Test Fictional, use two plain paper sheets labeled FICTIONAL TEST FRONT and FICTIONAL TEST BACK, and never use a real identification card, insurance card, or patient data.
- [ ] Verify the expected publisher, double-click setup, and confirm there is no need to edit PowerShell permissions. Confirm it appears in Windows Installed apps.
- [ ] Open Scan Manager from Start. Select and test the Brother MFC manufacturer WIA driver. If no WIA device appears, confirm the manufacturer driver is installed; use the manufacturer's manual scan-to-file option rather than guessing compatibility.
- [ ] Save default scanner and test optional tray startup. Exit and reopen; confirm preferences are retained.
- [ ] In EdgeClinical Settings > Devices & scanners, connect the local ScanInbox under %LOCALAPPDATA%\EdgeClinical\ScanInbox. Do not connect a network, shared or synced folder. Confirm workstation encryption and local folder permissions with IT.
- [ ] On the fictional chart choose Scan ID. Verify Identification is selected and cannot be relabeled. Capture the first page and confirm the native dialog. Review all pages, verify patient and category, preview the final file and reconfirm. Inspect the saved chart document and download it.
- [ ] Repeat Scan insurance card. Confirm Insurance Card category. Test Scan document with a different category.
- [ ] Select manual batch and capture both fictional front/back pages. Confirm correct page order and exactly two pages in the final PDF. Test duplex only if supported by the installed WIA driver; record unsupported separately rather than assuming both sides were captured.
- [ ] Cancel or close the scan; verify no document was saved. Test interruption and request expiry. Confirm no residual fictional capture files in ScanInbox after cleanup. For any leftovers, have IT investigate before clinical use; do not delete unrelated records or files. Confirm browser reconnection after refresh.
- [ ] Sign off on correct patient/category, file readability, export/backup and audit behavior in the test environment. Verify no unexpected access by other clinic accounts/roles. Record device/model, Windows version, WIA driver version, observed supported modes, date and tester; do not include PHI or screenshots of real charts.

## Release decision
Automated browser simulations and CI install/uninstall do not certify a physical scanner. Any failure or unverified mode is a release blocker for that mode. Record actual results; never mark a test complete solely because a checklist exists. Clinical use requires security and records-management approval. Deploy only after successful applicable tests, signed package and independently approved digest. Do not enable the download by hashing an unsigned artifact.
