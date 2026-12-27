# Claim.MD integration and onboarding

**Status:** Claim.MD is a third clinic-selectable clearinghouse. Local setup,
payer routes, claim preparation, immutable holds and fictional workflow
simulation are implemented. The API protocol client and CLI are for the
vendor-issued test account only. The EHR does not yet transmit clinical
claims or post electronic remittance from any clearinghouse. Do not enable
production billing on the basis of a local hold or checklist.

## Account model and initial setup

Use the practice-direct model: every customer has its own Claim.MD account and
portal access. This avoids a single vendor account containing unrelated clinics'
claims. Confirm this account model and API plan with Claim.MD. Each account
requires its own AccountKey, status cursor and ERA cursor. If multiple clinics
share a legitimate Claim.MD account, do not activate until account-wide polling,
routing and rights have been designed and approved for that arrangement.

1. Obtain Claim.MD account and API access; retain contract, BAA and account
   number. For a developer test account request, contact Claim.MD through its
   vendor onboarding process; do not use the self-service registration for a
   test account. Confirm production registration, support and transaction fees.
2. In Claim.MD portal Settings → Account Settings, generate API AccountKey
   after authenticating. Separate test and production accounts/keys. Place
   credentials in Google Secret Manager, with clinic/account-specific
   references and least-privilege service access. Never send a key in chat,
   enter one in the EHR setup form, commit it, or expose it in logs. Rotate or
   revoke through Claim.MD if exposed; test credentials must never be accepted
   for production. The EHR displays a nonsecret reference stem, not a secret
   or proof that one exists. Suffix that stem with -test and -live. Do not
   configure a live key on a test runner.
3. In EHR Billing → Claims management → Billing connection setup select
   Claim.MD. Verify organization or individual billing entity name, NPI,
   TIN, taxonomy, billing and service addresses, ZIP+4, authorized signer,
   contact details, and rendering providers (NPI and taxonomy); payer-specific
   provider IDs/PTAN and state Medicaid IDs when applicable. Complete
   provider registration in the Claim.MD portal. AccountKey does not replace
   trading partner submitter/receiver IDs for X12 files; obtain actual envelope
   values from the companion guide. Do not copy another clearinghouse's IDs.
4. Billing → Clearinghouse workspace: choose API, SFTP, or manual
   (API recommended; only the API sandbox client is implemented here).
   Mark the onboarding milestones and complete the Claim.MD checklist.
   Configure each payer using Claim.MD payer directory, with a separate ID
   and enrollment status for 837P, 837I, eligibility, claim status and 835.
   Claim.MD claim status uses delayed response polling; this is not a claim
   status 276/277 real-time implementation. For paper-only payers use
   ordinary paper workflow. Do not apply another vendor's enrollment approvals.
5. Direct practice customers complete enrollment in their portal by provider
   and payer: professional/institutional claims, ERA, eligibility, attachments
   if used. EFT is a distinct payer/bank enrollment and must be verified by
   the practice; do not collect bank credentials in the EHR. Confirm
   clearinghouse transmission approval policy and any required payer-specific
   enrollment forms, signatures or test approvals. Keep manual approval while
   piloting. Record dates/evidence outside the EHR checklist.
6. The doctor's signed encounter, current insurance, correct payer,
   subscriber information, CPT, ICD-10, units, modifiers, place of service,
   provider/claim identifiers and charges must pass local review. Institutional
   claims also need appropriate bill type, revenue codes, status and dates.
   COB, corrected/void claims and institutional-specific requirements need
   separate validation; the current pilot holds but does not release them.

## API protocol and release requirements

Official technical specification: https://api.claim.md/ .
Official account/test guide:
https://docs.claim.md/docs/test-account-quickstart-guide and
https://docs.claim.md/docs/test-account-disclaimer-read-this-before-using-a-test-account .

- HTTPS POST to svc.claim.md/services, AccountKey in request body.
  Upload uses multipart form with File and Filename; other implemented
  operations use URL-encoded fields and Accept application/json. Never
  send a key to an arbitrary URL or follow redirects. Respect the published
  100 requests/minute limit across every worker/account.
- /upload/: approved 837P/837I or Claim.MD-supported file format. Store a
  stable claim ID in REF*D9 (or remote_claimid in alternate format), stable
  service line ID in REF*6R or remote_chgid; agree with vendor on update
  matching. Review each claim acknowledgement, not just HTTP success.
  Unknown submission status: hold for reconciliation, never blindly retry.
- /response/: poll using the saved last_responseid; store claim-level
  response events and rejections, advance cursor only after durable atomic
  ingestion. Acknowledgment is not adjudication. Preserve denial and
  corrected/void workflow and payer ICN; no automatic resubmission.
- /eralist/: use ERAID and Page, include previously downloaded items as
  needed; persist last_eraid only after all pages/items durably processed.
  /era835/ or /eradata/ for the details. ERA can include multiple claims,
  service lines, reversals, adjustments, patient responsibility and zero-pay
  claims. Match by stable line ID, PCN, payer, subscriber, service date,
  procedure/modifiers. Reconcile payments and adjustments per charge, never
  post unmatched, unbalanced or duplicate remittances. Use atomic ledger
  changes and separately reviewed corrections, reversals and denials.
- /eligdata/ or X12 270/271: map payer ID, date, provider identifiers,
  subscriber/patient relationship and demographics from authorized records;
  do not infer coverage from HTTP success. Test returns a sample, not
  actual verification. The sandbox client implements structured eligibility.
- /payerlist/ for transaction capabilities; /enroll/ and /appeal/ links,
  portal modifications/notes and attachments are documented vendor options.
  No enrollment, appeal or attachment API side effect is enabled by this
  release. For direct accounts use the vendor portal. Vendor-only account
  model would require added enrollment/support functionality.
- Production release gates: finalized representation and payer companion
  validation, real account-bound secret resolution, permission/audit checks,
  test/prod isolation, durable cursor progress/reconciliation, per-account
  global rate limit, idempotent release and ledger changes, secure storage
  and retention, operational monitoring, independent testing, clearinghouse
  and clinic approval. Preserve existing Availity and Inovalon routes;
  changing vendor does not release or duplicate existing holds.

## Test procedure

Run unit/regression and browser tests first using fictional records. For
vendor smoke testing only, obtain a test account and use Claim.MD's documented
fictional identifiers (never real provider or patient details).
The test program refuses to run unless confirmed with
EDGE_CLAIMMD_TEST_CONFIRMED=1 and EDGE_CLAIMMD_TEST_ACCOUNT_KEY is supplied.
Inject the key securely as environment secret; do not type it in shell history.
Run `node scripts/claimmd-test.mjs --payer TEST_PAYER_ID` to check payer list,
eligibility, status and ERA. If an approved fictional file is ready, append
`--upload-fictional /path/fictional-sample.837` (supported alternate test
format extensions also permitted); the file must be synthetic and valid using
the current vendor companion guide. Review returned statuses in the vendor
portal. Verify accepted, REJECT and DENY cases (use vendor test policy values),
multiple lines and dependent coverage, status cursor/replay, 835 download
and manual matching. Test timeout without duplicate upload. Do not use any
patient data, actual provider IDs or bank data in the test account.
Never infer production approval from this test. When switching environments,
verify the account and key independently before allowing any PHI.

### Administrator external test checks

For each **isolated staging clinic** the checklist displays reference stem
claimmd-<24 hexadecimal characters>. The suffix is those 24 characters
uppercased. Inject the vendor-issued **test** AccountKey from Secret Manager as
EDGE_CLAIMMD_TEST_ACCOUNT_KEY_<SUFFIX>, set
EDGE_CLAIMMD_TEST_PAYER_ID_<SUFFIX> to the vendor-approved fictional payer ID,
and set EDGE_CLAIMMD_TEST_CONFIRMED_<SUFFIX>=1 only after confirming this is
a separate test account and staged clinic. Do not configure these flags or keys
on production. Organization administrators can then run the fixed payer,
eligibility, status and ERA list tests in the workspace. Only aggregate counts
and recognized/not-recognized results return; neither actual chart data nor
raw vendor results or credentials are accepted or exposed. This is manual
connectivity testing, not background account-wide ingestion. Use the
CLI for approved fictional claim-file upload and 835 envelope verification.
