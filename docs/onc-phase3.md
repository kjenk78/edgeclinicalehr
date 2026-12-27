# EdgeClinical certification engineering — phase 3
Date: 2026-12-24. Builds on phase 2 (PR #76) and phase 1 (PR #75).
Development evidence only. **Not a certified module or a live patient-data
feature.** No frontend, scheduling, documentation, billing, database schema,
production identity or Google Cloud deployment changes.

## Broader standards mapping
The Phase 2 loopback FHIR service now advertises ten resource types. In
addition to its original seven, it supports scoped read/search for:
- MedicationDispense: posted, nonvoid records with product text, date,
  quantity, unit, directions, and a recorded signing intent and prescriber/
  dispensing staff confirmation. Link to a mapped signed stock order only
  when its dispenseId and the dispense rxOrder agree. No inferred medication use or RxNorm code. Void/ambiguous
  records require review rather than asserting a completed dispense.
- Encounter: explicitly Completed appointment, known visit mode, valid date,
  and matching nonmasked signed note with the same date and patient. No
  appointments-as-encounters assertion, invented time zone, or no-show.
- DocumentReference: current, signed nonmasked note body only, exact UTF-8
  source snapshot in a base64 text attachment, recorded signature timestamp,
  and corroborated encounter reference when available. Final docStatus is
  asserted only for the source Signed status. Legacy synthetic signatures,
  drafts, conflicting patient identity, and oversized notes are excluded.
  Signed addenda, supervisor signatures and fully coded note type/provenance
  are not mapped to FHIR; a dedicated DRS/legal review (including separately
  maintained psychotherapy notes) is required before any real-data exposure.

These types accept patient, status and _id filters using the same grant
and search limitations as Phase 2. The synthetic wildcard read/search
scope covers the expanded ten-type set after server restart; explicit
scopes remain type-limited. The legacy Phase 1 collection endpoint retains
its original seven-type contract and does not load notes/dispenses/visits.
No US Core profile validation has occurred. Allergy free text continues
to require substance/reaction/verification mapping; the shared
vaccines/injections workflow still cannot identify genuine immunizations
without explicit clinical classification. No fake allergy or CVX records.

## Patient record exports (EHI criterion engineering)
The ONC §170.315(b)(10) test method requires a computable, complete single
patient export and a complete patient population export, with user access
restrictions and publicly accessible format documentation. This pilot
creates computable **partial** selected-source JSON with an explicit
coverage manifest and never labels it complete. A population preview uses
all indexed patients of the authorized Subadministrator's home clinic
only, not a whole-product or multi-clinic export. This is independent of
FHIR Bulk Data and cannot satisfy that distinct standard.

- Uses exact stored and embedded scope plus active home-clinic staff role.
- Both export routes are restricted to Subadministrator, excluding
  Clinician, billing, front desk, patient and organization-wide admin
  identities in this deliberately limited harness.
- Selected chart/record fields, standalone questionnaire submissions,
  inline documents and separately indexed scan files. File byte sizes,
  canonical base64, supported content signatures/basic UTF-8 and scan
  source hashes are checked. Missing/corrupt files are not returned as
  valid; issues, metadata and counts remain visible. No malware detection
  claim or orphan-file attribution.
- Explicit selected-field projections, nested scope checks, storage ID
  validation, named credential filtering, exclusions of unreviewed sources
  and masked notes, no broad backup of clinic or global data. The selected
  fields may include sensitive free text and signatures; this is not an
  approved patient release policy or de-identification process.
- Source inventory documents all currently reviewed sources. See
  [the computable output format](ehi-preview-format.md) for exact scope,
  omitted fields, integrity and known gaps. Public documentation publication
  and a complete DRS inventory/classification still outstanding.
- 20 patients per population; 1,000 record rows and 1,000 screening rows
  per patient; 100 attachments per patient; 8 MiB output; fail closed on
  scope conflicts or budget exhaustion rather than silently truncating.
  A non-snapshot local memory export, not a production scalable job
  or archive.

## C-CDA development foundation
A separate downloadable CDA-shaped XML summary uses the existing clinical
mapping and recorded free-text allergy and mixed vaccine/injection history.
Eight narrative sections: allergies, problems, medications, vitals,
diagnostic results, confirmed encounters, unclassified vaccine/injection
records and explicit limitations. XML 1.0 escaping and invalid-character
rejection; no input markup, DTD, external entities or outbound network.
No C-CDA templateId is asserted, no clinical author/attestation or official
organization identifier is invented, and missing information is explicitly
not a negative finding. This is a CDA narrative prototype, **not a conformant
C-CDA CCD**. Structured entries, required templates/terminology, document
provenance & signing, receive/parse/reconcile workflow, Direct transport,
official validator evidence and applicable version/test-method decisions
remain outstanding.

## Local activation and testing
The existing Phase 2 mock/memory loopback config in onc-phase2.md is still
mandatory. Add EDGE_INTEROP_PHASE3=true only for disposable fictional data.
Both new export routes and the CDA route fail closed when that flag, the
Phase 2 opt-in, memory, mock auth, exact loopback origin/configuration or
other boundary checks are missing. Do not enable these flags on live or
real-data staging systems.

Additional routes (POST JSON under /api/interoperability/phase3):
| Route | Body | Authorized staff | Response |
|---|---|---|---|
| /ehi/patient | {"patientId":"synthetic-p1"} | Active home-clinic Subadministrator | application/json attachment |
| /ehi/population | {} | Active home-clinic Subadministrator | application/json attachment |
| /cda-summary | {"patientId":"synthetic-p1"} | Active home-clinic Clinician, Supervisor or Subadministrator | application/xml attachment |

No caller-provided clinic, no FHIR bearer authorization for bulk EHI, no
writes to clinical records, no outbound communication. Existing staff
session required, role/clinic assignment re-checked before and after audit,
create-only audit event required before disclosure. Download filename contains
no patient identifiers; no-store and nosniff headers. Real authentication,
production authorization policy, multi-clinic memberships, consent, special
privacy categories, snapshot consistency, streaming and job authorization
remain to be designed and independently reviewed.

Verification:
```sh
node --test tests/onc-phase3-preview.test.mjs tests/onc-phase3-http.test.mjs
node --test tests/*.test.mjs tests/*.test.cjs
```
13 new test cases and 353/353 local tests passed. Tests exercise actual
server read/search and export requests, role and scope restrictions,
activation gate, XML escaping, integrity checks, missing bytes, conflicting scope and unreviewed-source denial, audit failure and limits.
Generated sample parsed successfully as XML with namespace and all eight
sections; this was a well-formedness check, **not** CDA schema/Schematron or
ONC conformance testing.

Phase 2 CI: MedWoRx workflow passed; billing unit tests passed; browser
tests failed waiting for inventory pricing "Change name" and SignalWire
"Reply inbox & delivery". Local Chromium executable payload unavailable,
so browser failures remain unresolved release blockers and their
equivalence to main is not independently established. No UI changes in
this phase and no claim that browser regression passed.

## Next milestones
1. Confirm criteria/version applicability with ONC-ACB/ATL and align full US
   Core profiling, terminology, required search and data provenance.
2. Complete DRS review, every storage source and omitted field, attachment
   completeness reconciliation, protected-record and third-party restrictions,
   publicly accessible format documentation, scalable single/population
   export with consistent authorized snapshots, audit and recovery. Develop
   population FHIR Bulk Data independently.
3. Implement true production SMART/OAuth with reviewed identity/authorization
   provider, discovery, launch, client registration, TLS and key lifecycle;
   complete token/consent/scopes and operational security review.
4. Implement C-CDA structured required sections/entries and receive/parse/
   reconcile flows; validate with accepted official test tools before
   external exchange. Address other applicable security, public health,
   quality, design and ongoing certification obligations in the roadmap.
5. Resolve both browser regression failures, test synthetic staging and
   obtain formal certification evidence before claiming compliance.

References:
- ONC electronic health information export:
  https://healthit.gov/test-method/electronic-health-information-export/
- ONC transitions of care:
  https://healthit.gov/test-method/transitions-care/
- US Core 6.1 profile catalog:
  https://hl7.org/fhir/us/core/STU6.1/profiles-and-extensions.html
- FHIR R4: https://hl7.org/fhir/R4/
- HL7 Consolidated CDA: https://www.hl7.org/cda/us/ccda/
