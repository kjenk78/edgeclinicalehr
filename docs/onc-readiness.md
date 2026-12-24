# EdgeClinical certification engineering — phase 1
Date: 2026-12-24. This is an engineering roadmap, not a certification attestation.

## Architecture and release boundaries
Keep the existing browser workspace, SOAP notes, scheduling, patient portal,
prescribing, billing, and Firestore records unchanged. Add a server-side
translation layer, then a standards-based authorization/resource service and
optional settings only where a test procedure or workflow needs them.
No production activation, data migration, external transmission, or changes
to note signing are part of this phase. Use fictional fixtures only.

## Baseline evidence
Reviewed the main branch source at ab5139c1344e0da179e7f654f15524444834f43c:
- `server.mjs` and `lib/api.mjs`: authenticated JSON routes, server-resolved
  clinic sessions, chart records, portal access and signature controls.
- `lib/store.mjs`: flat Firestore documents, JSON payloads and local memory
  store; server privileges and create-only writes are not equivalent to WORM.
- `dist/workspace.html`: existing `fhirClinicalExport()` and migration import
  are limited document/file workflows, not a FHIR resource server. The
  existing demo identifier namespace and browser-generated resource IDs are
  not certification evidence. Existing vital, note, diagnosis, medication,
  vaccine/injection and diagnostic-order workflows are useful source data.
- `lib/real-template.json`: collection catalog. `screeningSubmissions`,
  scanning and other server-side stores also require EHI coverage analysis.
- The README describes the original fictional prototype; server code shows
  newer backend capabilities, but neither is evidence of production
  security configuration, a BAA, certification, or successful clinical use.

## Implemented in this PR
- `lib/interoperability-preview.mjs`: read-only FHIR R4 collection Bundle
  translation for a single synthetic chart. Deterministic scoped identifiers,
  resolvable references, coded vital signs (LOINC), explicit UCUM units,
  ICD-10-CM source diagnosis codes, text-only chart medication statements,
  actual medication requests, diagnostic service requests and reported result
  observations/reports.
  Includes recorded BP components; preserves local calendar date without
  inventing a timezone, status, RxNorm identifier or allergy status. Distinguishes
  a local order or dispensing record from confirmed medication use. Diagnostic
  result values/units and flags remain source text; no invented numeric codes.
- Local engineering endpoint `POST /api/interoperability/preview`, body
  `{"patientId":"test-p1"}`; requires existing authenticated clinical staff
  session, matching clinic and patient storage metadata, and flags
  `EDGE_INTEROP_PREVIEW=true EDGE_STORE=memory EDGE_AUTH=mock`.
  Production Firestore and real-auth combinations always return 404.
  Never enable mock authentication on a real EHR. No public FHIR endpoint,
  client credentials, UI controls, bulk export or external transmission yet.
- Separate create-only server audit record on successful preview generation.
  Failure to write it suppresses the preview response. No audit completeness
  or tamper-resistance claim; no real PHI in tests.
- EHI source inventory (`docs/ehi-source-inventory.json`) reviews each of the
  36 workspace collections plus explicitly identified server stores and
  linked files. A regression guard checks for new unreviewed collections.
  This is not an export policy or a complete designated-record-set analysis.
- Synthetic unit and HTTP test coverage: `tests/interoperability-preview.test.mjs`,
  `tests/interoperability-http.test.mjs`, and `tests/ehi-source-inventory.test.mjs`. Existing billing
  CI workflow already runs all `*.test.mjs` and `*.test.cjs`.
- All data gaps are explicit; response is marked `complete: false` and is
  not a conformant US Core API, clinical document, or complete EHI export.

## USCDI/FHIR source coverage (initial, not exhaustive)
| Source in existing chart | Resource / coding | Phase 1 status and remaining work |
|---|---|---|
| patients.name, dob, phone, email, addr | Patient | Basic mapping; structured legal name, suffix, demographic elements, authoritative administrative gender mapping, search and profile validation still required. Sex at birth and gender identity must not be conflated with administrative gender. |
| patients.dx tuples | Condition, ICD-10-CM | Source code and label only; terminology validation, clinical and verification status, category, dates and problem/encounter distinction needed. |
| patients.medications | MedicationStatement | Chart statement only; source status translation and text directions; RxNorm and clinically validated statuses need mapping. A prescription, pharmacy record or dispense alone does not prove medication use. |
| patients.vitalsLog date, values, source | Observation; LOINC/UCUM | Basic BP, pulse, respiratory rate, temperature, oxygen saturation, weight, height, BMI. Keep unknown statuses; measurement timezone, provenance, additional body measurements and US Core constraints need validation. |
| patients.allergies | AllergyIntolerance | Not mapped: free-text field is insufficient to infer substance, reaction, severity, or absence of allergy. |
| patients.vaccines | Immunization / MedicationAdministration | Not mapped: vaccine and non-vaccine injections share a workflow; add explicit product class, CVX/MVX where appropriate, and review status. Do not send an injection to a registry as a vaccine. |
| appointments / notes | Encounter, DocumentReference, structured note elements | Not mapped: distinguish scheduled visits from actual encounters, signed from draft notes, preserve date and provenance. |
| orders and results | ServiceRequest, DiagnosticReport, Observation | Text-only ServiceRequest, DiagnosticReport and linked Observations mapped; preserve recorded value/units/reference range/flag without assuming meaning. LOINC, UCUM, dates, provenance, result status and US Core validation remain. |
| rxOrders, dispenses | MedicationRequest, MedicationDispense | MedicationRequest mapped with conservative source status and text directions; RxNorm, dispense links and independently verified transmission remain. Never label locally signed order as transmitted. |
| screeningSubmissions, chart screenings | QuestionnaireResponse, Observation | Not mapped: verify instrument identity, scoring, provenance and review states. |
| documents/scans, releases, signed forms, billing and notes | EHI export inventory | Not covered by Bundle. Initial source inventory added; include designated-record-set data and separate stores in full export analysis. Protect security secrets and unrelated clinic/patient records. |

## Milestones and acceptance gates
Scope and versions must be confirmed with an ONC-ACB/ATL before committing
to certification testing. Review the current regulations and enforcement
discretion, including the HTI-5 Final Rule. Do not implement retired criteria
merely to match an obsolete checklist.

| Workstream | Criterion / reference | Next deliverable and acceptance |
|---|---|---|
| FHIR service | §170.315(g)(10) | Resource routes and search capabilities, pagination, version/profile declaration, provenance, terminology validation, complete applicable USCDI coverage. Test against the selected Inferno kit version. |
| SMART and population API | §170.315(g)(10), §170.215 | Standards-compliant authorization service, app registration, PKCE, scopes, token validation/revocation, consent and patient context; separate Bulk Data export with authorized groups and asynchronous status. Negative tenant, scope, token and replay tests. Do not expose Firestore service tokens or treat a staff session as a SMART token. |
| C-CDA transitions of care and reconciliation | §170.315(b)(1), (b)(2) | Validated documents from recorded source data, safe parser, reconciliation review, selected exchange transport and validation using official test procedures (including negative cases). Keep existing note layout. Account for future effective dates of revised rules. |
| EHI export | §170.315(b)(10) | Inventory every existing patient-related record collection, attached/file storage, audit, unsigned/signed records and third-party store; classify inclusion under designated record set, not just USCDI. Implement documented user-initiated single patient and patient population exports with streaming, completeness counts and authorization. Never export login secrets or cross-tenant data. Public format documentation and tests for missing/corrupt linked records. |
| Privacy and security | applicable §170.315(d) | Verify production auth, scope enforcement, log integrity, emergency access, session controls, protected records, incident monitoring and restore tests. Inventory existing server-side and client-editable audit paths. Require independent security review before activation. |
| Quality reporting | §170.315(c)(1)–(3), as applicable/revised | Select exact measure set and reporting year with clinical/compliance owner, capture codified data and denominators/exclusions, reference implementation, validated QRDA/other required reporting formats. Don't invent quality results. |
| Public health | applicable §170.315(f) | Vaccine classification, valid vaccine coding and HL7 messaging/acknowledgements, IIS test trading-partner registration, case-reporting logic and routing where applicable. Never send a real report until approved with the relevant jurisdiction. |
| Design and evidence | §170.315(g)(3)–(5), as applicable/revised | QMS, accessibility evidence, safety-enhanced design and representative clinician usability testing. Document test protocol, participants, results, errors and remediation. |
| Certification | ONC program | ATL testing, ACB review and certification only after documented conformance; ongoing obligations and approved versions reviewed at release. |

## Standards references
- [ONC Certification Program](https://healthit.gov/certification-health-it/)
- [HTI-5 changes and timing](https://healthit.gov/resources/hti-5-final-rule-removals-or-revisions-of-certification-criteria/):
  revisions/removals include several older criteria in late 2026 and January
  2027; transitions of care revision is listed for January 2030. Consult
  the final rule itself and the selected certification scope for dates.
- [Standardized patient and population API test method](https://healthit.gov/test-method/standardized-api-for-patient-and-population-services-acb-atl/)
- [Inferno official g10 kit](https://inferno.healthit.gov/test-kits/onc-certification-g10/):
  version 8.1.1 at review; an available baseline is US Core 6.1.0,
  USCDI v3, SMART 2.0.0, Bulk Data 2.0.0. Confirm accepted versions at testing.
- [FHIR R4 vital signs profile](https://hl7.org/fhir/R4/observation-vitalsigns.html)
- [Transitions of care](https://healthit.gov/test-method/transitions-care/)
- [EHI export](https://healthit.gov/test-method/electronic-health-information-export/)
- [CQM record and export](https://healthit.gov/test-method/clinical-quality-measures-cqms-record-and-export/)

The preview does not pass any official certification criterion by itself.
Before deploying: complete implementation, independent security review,
synthetic staging tests, full regression/browser tests, official conformance
testing and required certification documentation. Do not send real PHI to
public test tools.

**Next phase:** See [phase 2 implementation and remaining requirements](onc-phase2.md).

**Phase 3:** See [the phase 3 development report](onc-phase3.md) and [EHI preview format](ehi-preview-format.md).
