# EdgeClinical Scan Manager — native Windows packaging (2.0.0)

This cumulative staged update includes the earlier Scan Connector pilot
(update 2026.12.20.1 / PR #25), reconciled with the current main-branch
changes. Use this update rather than deploying PR #25 separately. It is
**on by default**; set `EDGE_SCAN_PILOT=0` on the server to turn scan saving off.

## Clinic workflow

- Open a patient's Documents section. Scan ID and Scan Insurance Card
  select Identification and Insurance Card. Scan Document requires one of
  the existing chart document labels.
- Settings > Devices & scanners supplies the approved signed Windows setup (when release-gated), a native settings launcher and the folder connection.
- The workstation manager lists installed WIA scanners, saves a default
  device and preferred capture mode per Windows user, tests connectivity,
  and optionally starts in the Windows notification area. No background
  acquisition or scanning arbitrary folders occurs.
- Connect the dedicated ScanInbox once per browser tab. Start a chart scan
  and approve the request in Windows. The browser imports just its exact
  request-bound pages, not arbitrary scans.
- Single page and manual batch capture are available; the latter supports
  manually flipping an ID and adding additional pages. Experimental driver
  multipage/duplex uses TIFF frames when returned by a compatible WIA driver.
  Verify that both sides and all intended pages actually arrived. Driver
  support is not guaranteed; use manual batch or the vendor's scan-to-PDF
  utility as fallback.
- Review each page, verify patient and category, then review/confirm the
  final file. The final saved document is limited to 600 KB. A batch may
  include up to six image pages or a single PDF uploaded via Add scanned file.
- Preferences stay on the Windows workstation. The protocol includes only
  a random request ID and local page count, not patient identifiers or tokens.
  Old v1 folders retain their single-page behavior.

## Installation

Use the signed native Windows setup after release approval. It installs per user, with a Windows Installed apps uninstaller and no PowerShell execution policy changes. See `connector/native/RELEASE.md` for the Windows build, signature, hardware and Cloud Run release gates. If a verified installer is unavailable, the EHR displays a pending-release message. The old ZIP download is retired.

Windows 10/11, .NET Framework 4.8+, manufacturer WIA driver, Chrome/Edge directory picker and secure browser context are required. Test each actual device with fictional records.

## Verification and production release gates

Run `node --test tests/scan.test.mjs tests/scan-http.test.mjs tests/scan-manager.test.mjs`.
The eleven tests cover scope, labels, saves, validation, duplicate handling,
HTTP routes, manifest bounds and ordering, and selected source invariants.
The legacy ZIP and PowerShell tests remain for regression coverage only. Run
`node --test tests/scan-installer.test.mjs` for the approved-installer digest gate.
The new Windows workflow builds and smoke-tests setup and uninstall. Actual
Windows driver transfer (including duplex), tray behavior, hardware and
browser clickthrough must be independently verified before approval.
`tests/scan-browser.cjs` requires a working Playwright Chromium installation and
a separate memory/mock test server.

Before clinical enablement: run the full browser/native integration against
fictional pages, verify each scanner/driver and any duplex mode, approve/sign
the package and local execution, verify encryption and filesystem permissions,
check cleanup after interruptions, and independently review security. Complete
malware/content validation, backup/restore and record release integration
for scanFiles/scanIndex. Scan objects are currently separate from native chart
export and transfer workflows; pilot scans must be manually downloaded before
migration. No scan portal visibility is added. Do not enable the pilot for
actual patient records.
