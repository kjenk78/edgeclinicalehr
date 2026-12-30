# EdgeClinical Scan Manager — native Windows packaging (2.0.0)

This cumulative staged update includes the earlier Scan Connector pilot
(update 2026.12.20.1 / PR #25), reconciled with the current main-branch
changes. Use this update rather than deploying PR #25 separately. It is
**on by default**; set `EDGE_SCAN_PILOT=0` on the server to turn scan saving off.

## Clinic workflow

- Open a patient's Documents section. Scan ID and Scan Insurance Card
  select Identification and Insurance Card. Scan Document requires one of
  the existing chart document labels.
- Photo ID capture uses the same front/back guidance as insurance cards. Staff
  can capture the front using any enabled method and optionally capture the back,
  or save the front by itself. Review both labeled sides and the combined JPEG
  before saving it as one Identification document with the optional expiration
  date. Existing front-only scans and standalone PDF uploads remain supported.
  Patient-facing booking and secure form ID capture also supports an optional
  back photo, combined into one image within the existing upload limit.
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
  include up to six image pages for ordinary documents, two image sides for ID
  or insurance cards, or a standalone PDF for non-insurance documents.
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

## Clinic scanning methods and Ambir Web Connect

In Clinic & team settings → Devices & scanners → Scanner settings, an organization
administrator or the selected site's subadministrator can enable any combination
of Camera, Windows Scan Manager and Ambir Web Connect. Existing sites default to
camera and Windows Scan Manager; Ambir is opt-in. Add scanned file is always
available, even when all direct methods are disabled. Settings persist separately
per clinic in `scanSettings`; settings changes are audited. The scan dialog
loads fresh settings and the server rejects newly submitted direct scans from
disabled methods. Existing documents remain accessible.

For Ambir, install the signed model-specific TWAIN driver and
[Ambir Web Connect](https://ambir.com/ambirscan-web-connect-sdk/) on each approved
workstation. Test connection in Scanner settings. Insert the card in the
scanner, click Scan with Ambir in the patient chart, select the device if more
than one is detected, and scan the front and back separately. Preview and
confirm the complete result before filing it. No EdgeClinical Windows
Scan Manager installation is required for this method; the Ambir local service
must be running. The integration directly calls the vendor's documented
HTTPS REST API at `https://localhost:53052/api/twain/`. OCR and barcode reading
are disabled, no demographics or EHR credentials are sent, and the captured
images use the existing authenticated patient-specific save and final preview.
No automatic background scans or vendor cloud upload are initiated.

**Pilot/release gate:** Ambir's current documented local API has no application
authentication and accepts any origin. Localhost binding alone is not an origin
security control. IT must evaluate and enforce managed-browser/local-network
access to approved origins, restrict other untrusted browsing on scanning
workstations, confirm the vendor installer/driver signature and trusted
certificate, review vendor local data retention/temporary-file handling and
test with fictional records before clinical use. Never bypass certificate or
browser security warnings. Test actual model, front/back, wrong-patient
navigation, cancellation, local data cleanup and legibility. Closing the chart
aborts the browser's request; it does not guarantee the physical device stops,
so allow its current job to finish before starting another. Hardware and
browser permission behavior are not established by mocked integration tests.

Vendor REST and security references:
- https://github.com/AmbirTechnology/AmbirScanWebConnect/blob/main/docs/docs/rest-api.md
- https://github.com/AmbirTechnology/AmbirScanWebConnect/blob/main/docs/docs/guides/browser-security.md
