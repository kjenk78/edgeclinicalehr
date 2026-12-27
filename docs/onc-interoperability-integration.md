# EdgeClinical — consolidated interoperability engineering release
December 26, 2026 (Central). This branch integrates draft PRs #75, #76 and #77
with the current main branch, including clinical-read permissions, universal
migration ZIP, and the security monitor. It introduces a separate SMART Backend
Services and FHIR Bulk Data development interface. **No live PHI or production
API access is enabled. Not certified or ready for third-party clinical use.**
Existing SPA, clinical notes, billing, scheduling, medication, migration and
telehealth interfaces are unchanged. Existing clinic/network checks remain in
the normal application route. No database migration or deployment.

## What works in the isolated service
- FHIR R4 4.0.1 structured read/search across a bounded, explicitly registered
  fictional patient group; twelve mapped resource types (Patient, Condition,
  Observation, MedicationStatement, MedicationRequest, ServiceRequest,
  DiagnosticReport, MedicationDispense, Encounter, DocumentReference,
  AllergyIntolerance, Immunization), plus Group metadata. CapabilityStatement
  advertises only implemented interactions. Pagination is grant-bound.
- SMART Backend Services (client_credentials) using registered RSA public JWK,
  signed RS384 private-key JWT client assertion, exact issuer, subject,
  audience, kid and bounded expiration. One-time jti replay prevention;
  opaque five-minute bearer tokens held only as hashes. Explicit system
  read/search scope; no writable resource interaction. SMART discovery at
  `/.well-known/smart-configuration` on the FHIR base. Scope can never extend
  to a patient absent from the assigned group. All PHI-like fixtures are
  isolated synthetic data. The earlier staff PKCE code exercise remains
  separate and is not a real SMART patient-facing authorization endpoint.
- FHIR Bulk Data STU2 **subset**: Group/$export GET with Prefer: respond-async,
  202 Content-Location, polling with Retry-After, completion manifest with
  authenticated URLs, one NDJSON file per returned resource type, optional
  _type and _outputFormat, DELETE cancellation and expiration. Token refreshed
  for the same pre-authorized client may retrieve a job if it retains all
  required scopes. No anonymous or reusable public download links.
  No incremental _since, _typeFilter, Patient/$export or system-wide export.
  No indication of full Bulk Data or US Core conformance.
- Clinical mapping preserves source semantics. Current matching structured
  allergy checklist entries, explicitly recorded NKDA (SNOMED CT 409137002)
  when no contradictory allergy exists, and recognized vaccine labels with
  verified CVX codes. A historical unknown-formulation influenza vaccination
  can use CVX 88; ambiguous mixed vaccine/injection records remain unmapped.
  Positive allergy entries remain text-only pending terminology validation;
  unreviewed/stale allergy text, unknown reactions, unstated administrative
  gender, unsupported vaccine products and unrecorded dose/status are not
  fabricated. No assertion that every clinical field is represented.
- Existing EHI and CDA prototypes remain isolated. The merged migration ZIP is
  separate: it is neither the asynchronous Bulk Data API nor a complete
  designated-record-set (DRS) EHI export. Source inventory updated for
  insurance, eNavvi and security-monitor stores.

## Local setup (fictional data only)
The normal server binds its local test port; do not expose mock auth to a
network. The backend paths themselves require a direct loopback request, no
forwarding headers, an exact Host, memory/store mock auth, and explicit
configuration. Use disposable data only. Create a distinct fictional clinic
and patient IDs through the local mock records API, then register them in the
configuration at start (this is a static single service-client registration,
not a production client enrollment interface). Generate a temporary RSA >=2048
key pair in a local private workspace; keep the private key with the client.
Set public JWK kid and alg=RS384 (do not put a private key in env).

```sh
PORT=8080 EDGE_STORE=memory EDGE_AUTH=mock \
EDGE_INTEROP_PREVIEW=true EDGE_INTEROP_BACKEND=true \
EDGE_INTEROP_BACKEND_ORIGIN=http://127.0.0.1:8080 \
EDGE_INTEROP_BACKEND_CLIENT_ID=fictional-client \
EDGE_INTEROP_BACKEND_CLINIC=fictional-clinic \
EDGE_INTEROP_BACKEND_PATIENT_IDS='["fictional-p1","fictional-p2"]' \
EDGE_INTEROP_BACKEND_PUBLIC_JWK='<public JWK JSON>' node server.mjs
```

Routes relative to /api/interoperability/backend:

| Route | Request and behavior |
| --- | --- |
| GET /fhir/metadata | R4 experimental capability |
| GET /fhir/.well-known/smart-configuration | SMART backend discovery |
| POST /token | application/x-www-form-urlencoded with grant_type=client_credentials, client_assertion_type=urn:ietf:params:oauth:client-assertion-type:jwt-bearer, client_assertion=RS384 JWT, scope=system/Patient.rs system/Observation.rs etc. |
| GET /fhir/Patient, /fhir/Observation?patient=... | FHIR searchset |
| GET /fhir/{type}/{id} | Authorized FHIR resource |
| GET /fhir/Group/authorized-clinic | Configured group, system/Group.r required |
| GET /fhir/Group/authorized-clinic/$export?_type=Patient,Observation | Prefer: respond-async; scope includes Group.r and every selected resource .r |
| GET /jobs/{job} | Authorized status or manifest |
| GET /jobs/{job}/{type}.ndjson | Authorized NDJSON attachment |
| DELETE /jobs/{job} | Cancel and delete job |

The backend configuration authorizes one explicit group (up to 20 patients)
and the supported read/search resource types; requests must be within this
pre-authorized group. Grants are in bounded process memory, expire after five
minutes, and assertions replay-protected while valid. Jobs held at most ten
minutes, eight jobs, 8 MiB serialized resource budget each; no partial
successful manifests if a build fails. Clinic suspension is rechecked before
disclosures. Every successful token issue, resource access, job initiation,
manifest access and download requires a create-only audit write. Data is
re-read from memory, not an atomic population snapshot. No side effects on
clinical records. The localhost service intentionally cannot run against
Firestore or nonmock auth; restarting clears all tokens and jobs. External
registration, persistent token/replay and job storage, operational
revocation/consent, rate limits, concurrency, TLS, audit completeness,
separate psychotherapy-note classification and authorization remain gates.

## Validation
```sh
EDGE_STORE=memory EDGE_AUTH=mock node --test tests/onc-backend-bulk-http.test.mjs
EDGE_STORE=memory EDGE_AUTH=mock node --test tests/*.test.mjs tests/*.test.cjs
```

HTTP tests generate actual RSA signatures, verify client discovery, exact
audience, signature tampering/wrong key, repeated assertions, expired tokens,
denied write scopes, clinic and explicit group isolation, read/search, page
continuation, structured allergy and recognized vaccine data, group export,
manifest and NDJSON count/content, direct file auth, wrong scope,
cancellation, clinic suspension and rejection of live store/configuration.
The previous phases' actual route tests and regressions remain in the suite.
All test data is fictional. Formal HL7/Inferno validation is not performed by
these software tests.

## Route to a production certification candidate
1. Decide the target certification scope with an ONC-ATL/ACB under the current
   HTI-5 final rule and intended CMS customer requirements. Do not design
   to removed criteria. Check the 2027 transition rules and §170.315(b)(1)
   revisions effective 2030 separately.
2. Complete USCDI v3 / US Core 6.1.0 (or approved SVAP versions): mandatory
   profiles, terminology, granular search parameters, accurate admin gender,
   USCDI data classes, provenance, document types, explicit immunization
   classification, structured allergies, RxNorm/LOINC/SNOMED mapping and
   verification. No fake codes or data. Validate all source classes in the
   target HL7 validator package, and confirm no missing mandatory data when
   it is actually present in source charts.
3. Review production architecture with security and privacy specialists:
   standards-compliant OAuth authorization server with SMART patient/user
   launch, confidential and public clients, PKCE/OIDC, consent/revocation,
   backend key enrollment/rotation, durable scoped jobs and signed/audited
   data disclosures, TLS, production/staging isolation, documented EHI and
   patient-access policies. Use a separate fictional hosted test tenant, not
   real-data staging. Do not relax loopback/memory gates to run Inferno.
   Production integration must fail closed until approved.
4. Complete asynchronous Bulk Data spec including _since/delta semantics,
   scalable storage/transactionTime, job lifecycle, group and population
   conformance. Complete standard C-CDA transitions of care exchange and
   clinical reconciliation/incorporation without silently changing existing
   notes. Publish EHI export documentation and implement complete single
   patient and population DRS export including patient-linked files and
   applicable external source information. Validate patient portal rights.
5. Test via official ONC-approved Inferno g(10) using only fictional records,
   current US Core 6.1 / USCDI v3, SMART 2, Bulk Data 2; validate applicable
   transitions-of-care, eCQM, safety, accessibility, security requirements
   and program-specific criteria. Register ATL/ACB only after documented
   successful conformance and regression. No claim that internal tests are
   official certification. No deployment from this draft.

Official references:
- ONC HTI-5 final rule:
  https://healthit.gov/regulations/hti-rules/hti-5-final-rule/
- ONC test methods:
  https://healthit.gov/certification-health-it/onc-health-it-certification-program-test-method/
- US Core 6.1.0:
  https://hl7.org/fhir/us/core/STU6.1/
- SMART Backend Services STU2:
  https://hl7.org/fhir/smart-app-launch/STU2/backend-services.html
- Bulk Data STU2:
  https://hl7.org/fhir/uv/bulkdata/STU2/export.html
- CDC CVX:
  https://www2.cdc.gov/vaccines/iis/iisstandards/vaccines.asp?rpt=cvx
- Allergy negation semantic:
  https://hl7.org/fhir/us/core/STU6.1/StructureDefinition-us-core-allergyintolerance-definitions.html
