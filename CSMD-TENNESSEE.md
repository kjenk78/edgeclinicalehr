# Tennessee CSMD reporting readiness pilot

**No production reporting, outbound transmission or clinical controlled-substance authorization is implemented.** Continue separately fulfilling current reporting duties. Do not submit either fictional fixture to Tennessee unless its support team first authorizes that exact test method and test identifiers.

## Registration
Use the official [TN Rx Report registration](https://www.tnrxreport.com/NewRegistration.aspx) and request software-submitter/SFTP access. Use the legal responsible organization, authorized contact and dispensing-location DEA credentials. Follow Tennessee's instructions for additional dispensing sites, testing, credentials, and account approval. Avoid storing state usernames, passwords, security answers, DEA credentials or patient data in code or issue trackers.

See the Tennessee CSMD Data Collection Manual, v2.2 (March 1, 2026), and current applicable state statutes/rules. Confirm the precise mandatory fields, terminators, file naming, zero-report marker convention (manual pp. 47–48), and error/reconciliation protocol with the state. The sample files use test flag T and deliberately unusable fictional identifiers. They are not validated against Tennessee's actual intake system.

## Workspace
Medication inventory → TN CSMD reporting. Organization administrators and clinic subadministrators only (backend enforced); clinic suspension blocks access. The queue derives from *saved* clinic stock/dispense records. Verify product schedule and NDC; nothing is inferred from name. Attest actual patient supply or flag a potential exclusion for review. The system invalidates reviews when the source record or catalog classification changes. Voids require review. A day with no saved rows is not necessarily a reportable zero day. Audit writes are in dedicated server-only collections; patient chart/portal payloads do not include them. No live state report is generated.

## Production prerequisites (not yet implemented)
- Verify each dispensing site's legal authority, state reporting obligations, approved submitter and site identifiers.
- Capture and validate every applicable ASAP field from an actual dispense, not merely a signed prescription, including the legally required patient/prescriber/dispensing identity, days supply, product, Rx/fill dates and numbers, payment and relevant diagnosis/other required fields. Resolve product/lot and compounded-product handling with Tennessee.
- Add reviewed production mapping, complete date/business-day/time-zone/holiday reconciliation, correction/void rules, zero-report certification, secure approved transport, secret storage, retry and duplicate prevention, state acknowledgment and error reconciliation, alerting, audit/retention and backup policy. The dedicated pilot collections need explicit inclusion in a compliant backup/retention plan before production.
- Run state-approved test submissions and obtain written approval before turning on any automated upload; no production switch is present.

## Verification
`node --test tests/csmd.test.mjs` verifies scoped permissions, review and invalidation, no patient identifiers in test output, test flag and segment counts, and no send endpoint. These are internal unit tests, not Tennessee validation.


## Update 33: per-clinic registration setup

Organization administrators can open **Administrator Console → clinic → CSMD setup** to record Tennessee reporting intent and review clinic information. The clinic address and phone are prefilled where available; clinic NPI and license information are displayed for review. Confirm the actual dispensing DEA, responsible contact, dispenser type and intended submission method. Changing relevant clinic information flags the configuration for review.

TIN is optional in the separate private clinic identifiers panel; it is not used by CSMD setup. A DEA registration certificate (PDF, PNG or JPEG, up to 4 MB) may optionally be attached; it does not block local setup when absent. Attachments are private, versioned, and require administrator authorization to retrieve. An upload does not validate a registration or constitute approval. Private setup and attachment collections are excluded from general patient/record exports and require a separate authorized backup and retention procedure.

A locally completed configuration still shows state approval pending. This release does not register a clinic with Tennessee, send data, retrieve a live CSMD report, or approve dispensing. Continue using the established reporting process.

Before production rollout, deploy the branch to a staging revision, check authenticated clinic-scoped setup using fictional data (save without certificate; optionally upload/download one), verify roles and suspended clinics, confirm print/export exclusion, and smoke-test existing functionality. Run `node --test tests/clinic-identifiers.test.mjs tests/csmd-site.test.mjs` and `node tests/csmd-site-browser.cjs` with a working Playwright Chromium installation.
