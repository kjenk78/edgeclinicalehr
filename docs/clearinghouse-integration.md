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
