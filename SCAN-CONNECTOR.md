# EdgeClinical Scan Manager — update 2026.12.20.2 (1.1.0)

This cumulative staged update includes the earlier Scan Connector pilot
(update 2026.12.20.1 / PR #25), reconciled with the current main-branch
changes. Use this update rather than deploying PR #25 separately. It is
**off by default**: set `EDGE_SCAN_PILOT=1` only in an isolated fictional-data
test deployment. No live Google Cloud deployment or main merge is performed.

## Clinic workflow

- Open a patient's Documents section. Scan ID and Scan Insurance Card
  select Identification and Insurance Card. Scan Document requires one of
  the existing chart document labels.
- Settings > Devices & scanners supplies the Scan Manager ZIP, a native
  settings launcher and the folder connection.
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

Extract the ZIP on a managed encrypted Windows workstation. After IT review,
approval and signing, run Setup.cmd. It executes the user-scoped PowerShell
installer without bypassing security policy, creates a Start menu shortcut,
and opens settings. No admin elevation, MSI/EXE, code-signing certificate,
network service or background scan is supplied. See the package README.

Windows PowerShell 5.1, Windows Forms, WIA driver, Chrome/Edge directory picker
and secure browser context are required. Any actual Brother MFC model or
other scanner must be tested with its installed driver.

## Verification and production release gates

Run `node --test tests/scan.test.mjs tests/scan-http.test.mjs tests/scan-manager.test.mjs`.
The eleven tests cover scope, labels, saves, validation, duplicate handling,
HTTP routes, manifest bounds and ordering, and selected source invariants.
ZIP integrity and JS syntax were checked. The native PowerShell code,
actual Windows setup, driver transfer (including duplex), tray behavior,
and browser clickthrough are NOT verified in this Linux environment.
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
