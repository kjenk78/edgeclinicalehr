# MedWoRx / EdgeClinical EHR — Quest Diagnostics interface onboarding

**Integrations → Laboratory network → Quest Diagnostics setup** stores only
organization administrator-controlled, clinic-specific onboarding metadata. The
generic lab-vendor selector and existing Labcorp integration remain unchanged.
No actual orders, results, patient records, credentials or production transport
are added here. The practice must confirm the account number; requisition
barcode numbers are not assumed to be the Quest client account.

## Vendor request

Use Quest's [EMR Interface Request](https://getmyinterface.com/), **For EMR
Vendors**, and specify whether the practice is an existing Quest customer and
whether this is a secondary account on an existing interface. Provide the
confirmed Quest client account number and ZIP as registered with Quest, practice
and vendor contacts, and desired bidirectional interface. Do not submit PHI.
The [Connectivity Help Desk](https://www.questdiagnostics.com/contact-us/request-ehr-interface-support)
is 1-800-697-9302 (1, then 2, then 2); Quest's
[onboarding guide](https://www.questdiagnostics.com/content/dam/corporate/restricted/images/medical-groups-lpg-phase-2/bayview/Enterprise-Accounts-Onboarding-Guide_Sample.pdf)
describes certification, implementation and test directory mapping.

Request wording: "MedWoRx is an existing Quest Diagnostics customer. We are
requesting a new bidirectional interface to EdgeClinical EHR, a product of APRN
Edge Inc., initially for one practice location. Please assign a connectivity
analyst and provide the current ordering/results interface specification,
test environment, test catalog, certification process, fees, and activation
requirements. We will not send patient data until testing and approval are
complete. Please advise whether a parallel interface is possible before
transitioning from any prior EHR."

## Engineering and release gates

Quest's clinical connectivity team must supply the **current account-specific
interface profile and transport** before implementation or transmission. Do not
reuse Labcorp credentials, HL7 profile, proprietary endpoints, or test codes.
The read-only Quanum EHR FHIR access program is not assumed to be a clinical
ordering/results interface. Confirm HL7 version/message types, result transport,
delivery acknowledgment, identifiers and provider routing, and separately
provisioned test and production credentials in Google Secret Manager.

- Map vendor-approved account, ordering site, practice, provider NPI and
  patient/order/accession identifiers. Import Quest-approved test catalog and
  mapping including specimen, collection/fasting, ask-at-order-entry, diagnosis,
  insurance/client/patient billing, ABN and requisition/label requirements.
- Establish reliable idempotent send, correlation of each acknowledgement,
  unknown delivery reconciliation without blind retry, reject and cancellation
  workflows. Verify order identity independently of HTTP success.
- Preserve result values, units, reference ranges, flags and status, including
  partial, corrected, amended and cancelled results. Quarantine unmatched or
  ambiguous clinic/account/patient/order/accession identities. Keep version
  history and prevent duplicate chart entries or unsigned automatic release.
- Route critical results to the appropriate clinical inbox with acknowledged
  review and escalation. Verify correct clinician attribution and audit events.
  Clinical review and portal release must follow the applicable practice and
  legal policy; do not treat a received message as approval or a diagnosis.
- Test with vendor-approved fictional patients, orders, specimen identifiers,
  negative/mismatch and duplicate/error fixtures. Validate end-to-end with Quest
  before deploying a production transport. Confirm documented security/BAA
  scope and operational ownership. Keep existing paper/Quanum workflow until
  approved; do not disrupt prior EHR routing.
- Actual practice credentials, test specifications, contractual terms,
  connectivity approval, clinical safety tests and live signoff are separate
  release gates. The setup stage is self-reported and **cannot activate** anything.

Run `node --test tests/quest-setup.test.mjs` and
`node tests/quest-setup-browser.cjs` for fictional clinic, access and persistence
tests. The browser test requires Playwright/Chromium. No test calls Quest.
