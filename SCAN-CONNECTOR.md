# EdgeClinical scanner pilot — update 2026.12.20.1 (Scan Connector 1.0.0)

This is a staged update for manual deployment. The scan workflow is **off by
default**. Set `EDGE_SCAN_PILOT=1` only on an isolated fictional-data test
deployment. Do not turn it on for clinical records yet. This release does not
change the main branch or deploy a Cloud Run service.

## Workflow

Open a patient's Documents section. Scan ID and Scan Insurance Card select
Identification and Insurance Card, respectively. Scan Document requires an
existing Documents label before capture. Connect the scanner folder once per
browser session, scan one or more pages, review the file and confirm the
patient and label before saving. The resulting document appears in the chart's
document list. Authorized staff can also import an already scanned file.
Documents are limited to 600 KB each after processing.

## Windows workstation

Settings > Devices & scanners provides the connector download. See the
included README for review and setup instructions. It uses the installed WIA
driver, Windows PowerShell 5.1 and Chrome/Edge directory access, with no
network listener. Brother MFC compatibility must be tested with the specific
model and driver; other WIA devices can be tested the same way. For TWAIN-only
or proprietary devices, use manufacturer scanning software and Add scanned
file. The provided package is unsigned source, not a signed installer.

## Verification and release gate

Run `node --test tests/scan.test.mjs tests/scan-http.test.mjs`.
These tests use fictional data and cover HTTP authentication, role and
clinic boundaries, label allowlist, save validation, filtering, downloads
and concurrent duplicate saves. The browser test requires Playwright, a
working Chromium installation, and the memory/mock demo server, and physical
Windows scanning requires a separate workstation. Neither the physical
driver nor the complete browser interaction has been verified in this
environment.

Before clinical enablement: validate the browser workflow and physical
scanner on each workstation, approve/sign the connector, verify protected local
storage and cleanup, complete malware/content validation, backup/restore and
record release integration for scanFiles/scanIndex, and security/compliance
review. The scan objects are currently stored separately from existing native
chart export and record-transfer workflows; pilot scans must be manually
downloaded before migration. No patient-portal scan visibility is added.
