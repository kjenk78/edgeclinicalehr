# MedWoRx / EdgeClinical Labcorp interface initiation

Existing Labcorp clinic account is the first step, not authorization to automate
orders or retrieve results. This change adds **Integrations → Laboratory network →
Labcorp setup** as an organization-administrator-only, clinic-specific planning
screen. Labcorp account number and the *nonsecret vendor client identifier*
are distinct from API OAuth credentials. No real orders or results are sent,
downloaded or filed by this change; no production connection is enabled.

## Request to Labcorp

Use the official [Client Interface Request](https://www.labcorp.com/suppliers-and-vendors/emr-vendors/client-interface-request)
for the existing clinic and [EMR vendor relations](https://www.labcorp.com/data/emr-vendors).
For an initial interface without an assigned vendor analyst, coordinate with the
clinic sales representative and Vendor Relations Management. Provide:

- MedWoRx legal practice name, confirmed address and phone, existing
  Labcorp eight-character ordering account number(s), contact name/phone/email
  and fax if applicable. No patient information.
- EdgeClinical EHR vendor/product name, assigned vendor client ID if any,
  technical contact, desired bidirectional HL7/API interface.
- Request assigned analyst and divisional approval, current ordering/results
  specifications, test account, subscriptions, facility/application IDs,
  accepted lab test catalog, ordering provider mapping, certification steps,
  any costs, and production credentials/activation process. Do not make
  contractual commitments or submit patient data without practice approval.

Suggested request comments: "MedWoRx is an existing Labcorp customer and
uses EdgeClinical EHR. We want an electronic interface for lab orders and
acknowledgments, order status and discrete results and reports into the
appropriate patient chart. Please assign an integration analyst and provide the
current specifications, onboarding and certification requirements, test
environment access, and any interface fees. We wish to validate one clinic
first before making the integration available to other practices."

## Technical pathway

- Current [HL7 Order Submission](https://developer.labcorp.com/hl7-order) describes
  HL7 2.3 ORM, HTTPS, ER7 with carriage-return separators. Use Labcorp-supplied
  sending and receiving application/facility IDs, order control and placer
  identifiers, the approved test catalog and companion guide. The public
  minimum MSH/PID/PV1/ORC/OBR message is not the full account-specific payload.
  Confirm exact account and provider placement, specimen, collection, diagnosis,
  billing/insurance/ABN/AOE, codes, order frequency and required segments.
- [Authentication](https://developer.labcorp.com/authentication): OAuth client
  credentials, separately issued for sandbox, certification and production.
  Google Secret Manager for credentials and least-privilege access. The
  screen's reference stem is nonsecret; use separate suffixes. Do not
  persist API keys in clinical records or browser storage. Confirm exact
  gateway hosts and service subscriptions with the assigned analyst.
- [Order Results API documentation](https://developer.labcorp.com/order-results/overview):
  GET using account number, control number, sending facility and application.
  v2 response has an array of accession headers with ordered/performed items.
  Confirm whether Labcorp offers push HL7 ORU results or requires polling;
  retain both partial and corrected revisions and reconcile missed results.
  The public API supports JSON and PDF; use approved endpoint, no public
  user-provided URL and no patient records in requests during development.
- Correlate a stable local order ID/control number with accepted MSA ACK,
  appropriate patient and practice identifiers, billing ordering account,
  accession and lab test ID; never assume HTTP 200 means acceptance. Missing
  or wrong control number must be reviewed. No automatic order retry if
  acknowledgment is unknown. Reconcile before resubmission.
- Verify patient match using stored clinic, account, order, patient identity
  and provider; quarantine any ambiguous or unmatched result. Preserve result
  values, units, reference ranges, flags and dates. Partial, final, corrected
  and cancelled results remain distinct; require provider review, maintain
  critical alert acknowledgment/escalation policy and avoid overwriting signed
  notes or releasing reports to patient portal automatically. The local result
  candidate helper is review-only, not clinical diagnosis or a chart writer.
- Production requirements: map the approved patient/order identifiers,
  secure transport, clinic-specific account isolation, persisted idempotency
  and encounter linkage, authoritative ordering provider authorization,
  provider-inbox workflow, result version history, critical result handling,
  portal-release policy, access/deletion audits and independent certification.
  Review Labcorp-specific agreement, covered data flows and HIPAA safeguards.
  Maintain paper/Labcorp Link alternatives until the interface is approved.

## Current testing

Run `node --test tests/labcorp-interface.test.mjs` for synthetic ORM/ACK,
result reconciliation and per-clinic authorization checks. When the vendor
issues test credentials, inject them securely into the test runtime as
EDGE_LABCORP_TEST_CLIENT_ID and EDGE_LABCORP_TEST_CLIENT_SECRET. Set
EDGE_LABCORP_TEST_ENV to sandbox or certification, and
EDGE_LABCORP_TEST_CONFIRMED=1 only after confirming the isolated environment.
Run `node scripts/labcorp-token-check.mjs`. It checks OAuth exchange only;
never prints tokens, and cannot target production. No real orders or patients.
Vendor-approved synthetic orders and result fixtures are needed for full
transmission/correlation tests; only after those pass and the clinic approves
may production be activated.
