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
