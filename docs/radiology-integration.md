# Radiology network preparation — EdgeClinical EHR

Location: **Settings → Integrations → Radiology & imaging → Radiology network setup** (organization administrator only).

This change extends the existing Integrations card. One preferred radiology
network is saved independently for each clinic. The setup switch enables or
disables **preparation only**. No live orders, report polling, inbound result
webhook, automatic scheduling, chart filing, or patient-specific PACS launch
is present. Existing signed/manual/faxed imaging orders, referrals, and
result-review workflows are unchanged.

## Provider onboarding

- [Premier Radiology of Tennessee referring-provider resources](https://www.premierradiology.com/premier-radiology-tennessee-for-referring-providers/).
  Ask the clinic's representative and Intelerad/interface team whether the
  required direct order/result interface is offered, and request its current
  interface specification and certification process. The InteleConnect
  clinician portal alone does not establish EHR interface authorization.
- [RadNet referring-provider information](https://www.radnet.com/collaborations/referring-providers).
  Request the DeepHealth/RadNet integration analyst and site-specific RIS/PACS
  order, report, scheduling/status, and viewer-launch requirements. Verify
  regional differences before assuming a network-wide interface.
- Other HL7 provider: obtain equivalent specifications from the actual
  imaging organization. A generic HL7 option is not a certified connection.

For each clinic, request confirmed practice/facility identifiers and account,
authorized ordering-provider/NPI mapping, modality and procedure catalog,
laterality/contrast, diagnosis and medical-necessity data, scheduling
workflow, inbound report format, correction/critical-result notifications,
secure transport, acknowledgments, integration fees, sandbox access and
certification/signoff requirements. Confirm applicable agreements and
authorized data flows. Do not send patient data or make contractual
commitments during onboarding.

## Local implementation

- GET/POST `/api/radiology-setup` uses the authenticated organization
  administrator and validated clinic ID. The server stores nonsecret
  configuration in a separate collection. It rejects suspended/missing
  clinics, arbitrary endpoints, additional fields and nonadmins, including
  subadministrators. Saves use versioned preconditions and atomic audit
  writes. Switching vendors clears prior identifiers and requires saving
  the new vendor disabled first. Reopening restores the chosen clinic's setup. Confirmed test-clinic removal clears its setup and onboarding audit only, while preserving the other clinics.
- Secret references identify the clinic/provider scope only. No credentials
  or endpoint configuration can be entered through this UI. Future credentials
  must be provisioned separately in Google Secret Manager with least-privilege
  access, distinct test and production environments, and a vendor-approved
  transport. The existing application does not consume these references.
- POST `/api/radiology-setup/test` accepts only the clinic identifier and
  executes fixed fictional fixtures without connecting to any external
  system. A passed synthetic check is not connectivity or vendor certification.
- `lib/radiology-interface.mjs` demonstrates a minimal HL7 v2.5.1 ORM^O01,
  ACK and ORU^R01 workflow. It preserves an immutable placer order
  identifier and correlates the site, patient ID/assigning authority,
  name/DOB, order and provider, exam code, and accession. The parser supports
  only a deliberately narrow single-order narrative report profile, test
  processing ID, text observations and an illustrative local study-UID
  code. It quarantines unsupported structures, wrong identifiers,
  duplicate message controls and malformed references. Final, preliminary
  and corrected report candidates are distinct; abnormal/critical flags
  and a validated study UID are retained. Acknowledgment does not imply
  performance. No report is attached to a chart or released to a portal.
  The synthetic parser does not pretend to support all HL7 dialects,
  attachments, ADT, scheduling or vendor-specific codes.

## Remaining production work (after specifications)

1. Obtain approved transport/authentication/companion guides; build separate
   Intelerad and DeepHealth adapters behind a shared interface with a default-off
   transmission guard. Enforce clinic/vendor activation at every enqueue,
   send, retry, receive and reconcile operation.
2. Map the existing signed imaging order and provider authority; validate
   exam fields and patient/clinic identifiers. Persist immutable transaction
   identifiers, acknowledgement, status, cancellation and retry state;
   reconcile unknown acknowledgments before replay. Use vendor-approved
   test fixtures only until certification.
3. Validate inbound authentication and exact order/clinic/patient correlation,
   deduplicate transaction and report revision identifiers durably, quarantine
   mismatches for authorized review, and preserve all report revisions.
   Route signed final, preliminary and corrected results into the existing
   provider review workflow. Establish critical-result escalation,
   acknowledgment and release rules; do not auto-release.
4. Implement vendor-approved authenticated PACS viewer launch using supported
   study references; no URLs taken from inbound messages. Validate SSO,
   access/audit, scheduling/status, cancellation, privacy and portal visibility.
5. Complete end-to-end clinic/vendor certification, negative tests,
   security review, monitoring and approval before production activation.

## Tests

```sh
node --test tests/radiology-interface.test.mjs tests/radiology-setup-http.test.mjs tests/labcorp-interface.test.mjs
node tests/radiology-setup-browser.cjs
node tests/labcorp-setup-browser.cjs
node tests/multi-test-orders-browser.cjs
node tests/order-details-browser.cjs
```

The browser regressions require Playwright and an installed Chromium.
The HTTP and browser tests start local mock-auth servers using in-memory storage.
