# Clearinghouse integration — staging requirements

This branch contains routing preflight, not a working clearinghouse connection. Never submit real claims using this code.

## Public references
- Availity connection guide: https://essentials.availity.com/availity/documents/EDI_ConnectionServices_QuickStartGuide.pdf
- Availity response files: https://essentials.availity.com/availity/help-open/oxy_ex-1/onb-essentials-provider-help/EDI/response_files/_topics/c_edi_response_file_by_transaction.html
- Inovalon partner program: https://www.inovalon.com/resource/the-inovalon-strategic-partner-program/
- Inovalon payer directory: https://www.inovalon.com/payer-list/

## Configuration
Per clinic and environment: vendor, transport, submitter/receiver identifiers and qualifiers, payer/transaction mappings, enrollment evidence, versioned companion guide, secret-manager references. Never store credentials in Git or browser storage. Availity batch folders SendFiles and ReceiveFiles. Inovalon API endpoints, authentication, batch protocol and response schemas require partner onboarding; do not infer them from public marketing.

## Release gates
1. Obtain licensed X12 TR3s, payer guides, official form specifications and applicable permissions.
2. Implement encounter mapping, claim editing, paper rendering, X12 serialization and independent validation. Use unique persisted ISA/GS/ST control numbers; ISA15 test indicator for approved test files.
3. Verify clinic authorization server-side, audit events, encryption, restricted storage, BAA and vendor enrollment.
4. Test synthetic professional and institutional claims, multiple lines, modifiers, subscriber/dependent, corrected/void claims, duplicate prevention, rejected and accepted responses, timeouts and retries.
5. Correlate TA1 and 999 at envelope/transaction level; do not equate syntax acceptance with payer acceptance. Map Availity proprietary reports and vendor-approved claim-level responses; reconcile 835 separately with duplicate prevention and manual review.
6. Obtain clearinghouse approval before enabling production transmission. Keep test and production credentials and data isolated.
7. Verify existing cash-pay, copay, superbill and ledger workflows unchanged.

## Local preflight tests
Run node --test tests/clearinghouse-preflight.test.mjs from repository root. These tests cover configuration only, not actual EDI or integration. No production deployment is authorized by this document.

## Local clearinghouse workspace (Inovalon and Availity)

Open **Billing → Claims management → Clearinghouse workspace**. The existing
**Clearinghouse setup** preference is still the source of truth. Organization
administrators choose one vendor per clinic; Billing and clinic
Subadministrators can review local preparation for the clinic in their
authenticated session. The setup form does not accept credentials or endpoints.

1. Select the vendor and save an onboarding milestone and planned transport.
   Milestones are self-reported, not vendor attestations. Vendor-specific
   configuration remains separate if the clinic changes its preferred vendor.
2. Reuse the existing Billing payer directory and Billing identifiers/provider
   credentialing screens. The workspace reports on-file flags rather than exposing
   raw clinic tax identifiers. Record the payer's vendor-specific route and
   enrollment status separately for 837P, 837I, 270/271, 276/277 and 835.
3. Use the existing signed encounter → worksheet workflow. Review and mark an
   insured worksheet Ready. The new server preflight fetches the stored worksheet,
   patient, signed encounter, matching active payer, clinic billing profile and
   provider credentials. It performs local format checks and produces a canonical
   professional or institutional draft in memory; it does not return the private
   draft or any EDI. The existing CMS-1500 and UB-04 views are field reviews,
   not official form renderings. Patient display-name splits are provisional.
   Institutional drafts require an explicitly entered patient status.
4. After local checks pass, explicitly hold the worksheet. The server stores an
   immutable metadata snapshot in a dedicated collection using an atomic
   create-only key derived from clinic and signed encounter. Multiple requests,
   different worksheets for the same encounter, vendor switches, and form
   switches cannot create duplicate holds. A changed worksheet is detected on
   recheck and requires future revision/release handling; never treat a hold as
   approved for live transmission. Gross hold charges are not the insurance A/R.
5. Exercise the fictional test lab, with no actual patients, network calls or
   billing mutations: accepted and paid, rejected, denied, duplicate remittance,
   unknown status timeout and adjustment classification review. 999 syntax
   acceptance is not 277CA claim acceptance. A normalized balanced 835 is only
   a manual-review candidate. No payment is actually posted.

### Storage and permissions

- Dedicated server-side `clearinghouseOnboarding`, `clearinghouseRoutes`,
  `clearinghouseLocalHolds` and `clearinghouseLocalAudit` collections; never part
  of ordinary synchronized EHR records. No API keys, passwords, tokens, full claim
  payloads, or real remittances are saved in these collections.
- The server authorizes every request against the authenticated clinic and role;
  suspended clinics and patients cannot use the workspace. Only organization
  administrators may configure the vendor-specific transport and enrollment
  mappings, consistent with the existing preferred-vendor setting. Billing
  staff and clinic subadministrators may review and hold only in their active
  clinic. Audit events capture authenticated actor, clinic, time and local action.
- This is **not an electronic billing system ready to submit claims**. The real
  patient ledger, clinical record, checkout and inventory charge logic are
  intentionally unchanged. No real EDI or network transmission is generated.

### Remaining development / release gates

- Both vendor connections: applicable contracts/BAA, trading-partner enrollment,
  vendor-issued documentation, test credentials, and written production clearance
  as applicable. Do not guess API endpoints or authentication.
- Availity vendor registration: https://www.availity.com/multi-payer-portal-registration/
  and documented batch workflow:
  https://essentials.availity.com/availity/help-open/oxy_ex-1/onb-essentials-provider-help/EDI/_topics/c_batch_edi_transactions.html
  Available payer-sponsored transactions may have no charge; do not assume
  vendor or API access is free for all payers.
- Inovalon wholesale/referral partner credentials, endpoints and response schemas
  must come from the partner onboarding team.
- Licensed X12 implementation guides, payer companion guides, official form
  requirements and independent validation. Complete 837P/837I serialization
  including multi-line claims, subscriber/dependent, corrected/void, COB,
  institutional details and production-safe envelope and control numbering.
  No unlicensed/incomplete X12 submission artifacts are produced by this workspace.
- Integrate certified status/835 ingestion, real claim revision/release workflow,
  ledger/adjustment posting, payer denial workflows, access review, actual A/R
  aging, retries/reconciliation and real clearinghouse sandbox acceptance testing.
- Verify all repository regression workflows before deploying. No live
  transmission or claim payment posting until the associated gates pass.

### Tests

`node --test tests/clearinghouse-workspace.test.mjs tests/claim-formats.test.mjs tests/clearinghouse-preflight.test.mjs tests/billing-automation-policy.test.mjs tests/eligibility-api.test.mjs`

With Playwright Chromium installed: `node tests/clearinghouse-workspace-browser.cjs`.

## Availity approved Demo product — credentialed sandbox connection

The new **Availity external demo** panel in Billing → Claims management →
Clearinghouse workspace uses the approved Healthcare HIPAA Transactions Demo
product. It is separate from the earlier local fictional lab, the patient chart
eligibility readiness check and the local claim hold queue. No clinic or patient
identifiers, claim worksheets, billing records or user-supplied request parameters
are sent to Availity. The vendor receives fixed fictional test inputs only.

### Staging setup (not production)

The registered demo app is **EdgeClinical EHR Sandbox**, portal application ID
6190 (this is not the OAuth client ID). The approved product's client info
specifies client credentials, secret-post authentication, and the two demo
scope strings. The product reference specifies the `https://api.availity.com/v1`
base, including `/token`. The adapter fixes these values and rejects redirects;
it cannot accept production scope, endpoints, or patient data.

1. In the **staging** Google Cloud project's Secret Manager, create separate
   secrets for the approved demo API key and secret. Copy their actual values
   directly from the portal's approved-access page; never paste them into chat,
   Git, browser storage, app configuration records or shell history.
2. Give the dedicated staging runtime service account Secret Accessor **only**
   for those two secrets. In the staging Cloud Run service, reference these
   secrets as environment variables `EDGE_AVAILITY_DEMO_CLIENT_ID` and
   `EDGE_AVAILITY_DEMO_CLIENT_SECRET`. Set non-secret
   `EDGE_AVAILITY_DEMO_ENABLED=1` on staging only. Keep the flag unset or
   disabled in production; it defaults off. Do not use a production Availity
   subscription or credentials.
3. Deploy this branch to the staging service and sign in as an organization
   Administrator. Choose Availity in the test clinic's clearinghouse preference.
   Open the external demo panel, which will show whether the staging server
   configuration exists. The panel correctly does **not** claim connectivity
   until an actual request returns a confirmed vendor mock.
4. Run the "Eligibility — completed", rejected subscriber/provider, pending,
   retrying and validation-error scenarios. The supported professional cost
   estimate is a read-only fetch of a documented canned response ID. Verify each
   HTTP status and the vendor `X-Api-Mock-Response: true` response header.
   Pending/error scenarios are intentional; matching HTTP status proves the
   expected mock response, not a real insurance determination. No polling or
   automatic retry takes place. A mock response without recognized success shape
   or the expected HTTP status is not marked passed.
5. Claim Statuses and Payer List are approved product entries, but no named
   demo scenario IDs are published in the reference. Only fixed read/inquiry
   availability probes are available; they must return confirmed mock data and
   the documented successful response structure to pass. If a probe does not
   return the confirmation header, its body is discarded. Contact Availity for
   supported scenario IDs instead of guessing them.
6. The application exposes only the synthetic aggregate response and safe
   benefit amount fields, never raw JSON, names, member IDs, token, secret or
   upstream error text. Test intent and result status are recorded in
   the clinic's existing local audit collection. All existing billing and
   patient eligibility behavior remains disabled for external transmission.

Secret Manager / Cloud Run setup:
https://docs.cloud.google.com/run/docs/configuring/services/secrets

### Test harness

Local automated tests (transport is mocked; no vendor credentials needed):

`node --test tests/availity-demo.test.mjs tests/clearinghouse-workspace.test.mjs tests/eligibility-api.test.mjs`

The existing Playwright workspace test runs a mock transport through the server
API and checks that the UI displays only allowed test values. CI also runs the
existing full unit and billing browser regressions.

To test the real approved demo service, execute the credentialed smoke harness
from an isolated operator environment with the same secret-backed variables
already injected. It does not read or write any EHR database.

`node tests/availity-demo-smoke.mjs` (all explicitly documented scenarios)

`node tests/availity-demo-smoke.mjs --all` (also includes the two availability probes)

`node tests/availity-demo-smoke.mjs coverage-complete` (one scenario)

Exit 0 means all selected requests returned confirmed mock responses with the
expected protocol/status/shape. Exit 1 means one or more tests failed or was
unconfirmed. Exit 2 means no request was performed because configuration or
scenario selection was missing. A successful unit test with an injected HTTP
fixture is not the same as a credentialed vendor test.

The adapter allows one concurrent request and caps requests to 100 scenarios
per UTC day per process with at least 1.5 seconds between runs on that process.
These are not distributed quotas; use one staging instance and observe the
approved plan's 500 requests/day and 5/sec. Token caching is bounded to the
documented five-minute lifetime. Authentication errors do not log credentials,
bearer tokens or vendor response bodies. No secret is stored by EdgeClinical's
EHR records API.

### Official references

- Product reference (approved Demo):
  https://developer.availity.com/portal/catalogue-products/healthcare-hipaa-transactions-demo-1
- Getting started and mock-response instructions:
  https://developer.availity.com/partner/gettingstarted
- Coverages, Claim Statuses, Payer List and Professional cost-estimate docs:
  https://developer.availity.com/blog/2025/3/25/hipaa-transactions
- API guide:
  https://developer.availity.com/blog/2025/3/25/availity-api-guide

The Demo plan is canned data, not a certification or end-to-end payer test.
Professional claim submission (837P), institutional claim submission (837I),
835 ingestion and payment posting, and production eligibility still require
separate approved access, implementation and validation.

## Claim.MD (third clearinghouse)

See [Claim.MD integration and onboarding](claimmd-integration.md) for the
account-specific checklist, separate payer mappings, test credentials,
documented API client and certification/reconciliation release gates. Live
transmission and posting remain disabled.

## Live eligibility with each clinic's own key

Manage site → Clearinghouse (organization administrator only). `lib/clearinghouse-live.mjs` stores each clinic's Availity
client ID and secret or Claim.MD AccountKey encrypted, after the clearinghouse accepts it. Live checks are a separate
switch, off by default, that asks for a business associate agreement. Requests go out only when insurance or billing staff press
Check eligibility. Claims are still not transmitted. Inovalon has no public specification; add it only from partner documents.
Before first use: confirm the Availity Standard Plan scope and Claim.MD JSON field names with one real, consenting person.
