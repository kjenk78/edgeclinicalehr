# EdgeClinical certification engineering — phase 2
Date: 2026-12-24. Builds on the phase 1 read-only collection mapper and EHI
inventory. This is a **synthetic development harness**, not a production API,
certified module, or completed SMART authorization server. No UI, clinical
workflow, chart schema, Firestore migration, or deployment changes.

## Implemented
- Experimental FHIR R4 (4.0.1) CapabilityStatement and read/search subset
  for Patient, Condition, Observation, MedicationStatement, MedicationRequest,
  ServiceRequest and DiagnosticReport.
- Stable resource IDs and linked references; Patient identifiers from the
  existing chart ID and explicitly recorded MRN, under provisional,
  clinic-specific engineering namespaces. Do not treat these namespaces as
  official assigned identifiers. No invented gender or clinical terminology.
- Patient context and resource-specific read/search authorization, rejecting
  unauthorized clinics, patients, roles, suspended staff/clinics, requests
  for write scopes, cross-grant pagination, and unsupported query parameters.
- A local authorization-code exercise with explicit client and redirect
  registration, audience, selected patient, consent flag, state echo, S256
  PKCE, single-use codes (60 seconds), opaque expiring tokens (5 minutes),
  revocation, replay protection and authorization re-checks. A staff token
  is not accepted as a FHIR bearer token. The codes/tokens are stored hashed
  in bounded process memory; restart invalidates them.
- Create-only synthetic audit records for successful grants, reads/searches
  and revocation, without raw secrets in the audit. Audit errors suppress
  resource disclosure. This is not evidence of complete or tamper-resistant
  production auditing.
- Responses have no-store headers, FHIR OperationOutcome error bodies,
  searchset Bundles, limited page size and signed grant-bound continuation.
  Pagination reflects current synthetic records, not a snapshot. Resource
  count is limited to 2,000 per chart. No write, bulk or external transmission.

## Local-only setup
The dedicated routes are **closed by default**, including metadata. They
require all the following settings in a disposable environment:
```sh
PORT=8080 EDGE_STORE=memory EDGE_AUTH=mock \
EDGE_INTEROP_PREVIEW=true EDGE_INTEROP_FHIR=true \
EDGE_INTEROP_TEST_ORIGIN=http://127.0.0.1:8080 \
EDGE_INTEROP_TEST_CLIENT_ID=edge-local-test \
EDGE_INTEROP_TEST_REDIRECT_URI=http://127.0.0.1:24681/callback \
node server.mjs
```
Use synthetic records exclusively. Do not configure these flags on staging with
real data or production. The new service additionally checks the loopback
socket, exact configured Host and optional Origin, and rejects forwarded
headers. The existing application server itself is not a public preview
server; never expose mock mode to networks. The HTTP tests configure a
disposable memory server and seed fictional clinics, staff and patients.

Routes relative to /api/interoperability:
| Route | Purpose |
|---|---|
| GET /fhir/metadata | Draft capability statement with supported types and filters |
| POST /smart-preview/authorize | JSON synthetic staff-session-protected code issue |
| POST /smart-preview/token | Form-encoded code + verifier exchange |
| GET /fhir/{resourceType}/{id} | Read, requiring the corresponding patient scope .r |
| GET /fhir/{resourceType}?{filters} | Search, requiring the corresponding patient scope .s |
| POST /smart-preview/revoke | Form-encoded synthetic token revocation |

The authorize request requires response_type=code, configured client_id,
redirect_uri and aud (the exact loopback FHIR base), scope (e.g.
patient/Patient.rs patient/Observation.rs launch/patient), state,
code_challenge, code_challenge_method=S256, patientId (existing synthetic
chart ID), consent=true. The exchange requires grant_type=authorization_code,
client_id, redirect_uri, code, code_verifier. Revocation uses token and
client_id. No genuine app registration UI, redirect response, SMART discovery,
OIDC, refresh, external access, user/system scope, client credentials, or
population grant is advertised. These paths are test fixtures, not an OAuth
interface for clinical applications.

| Resource | Limited search parameters (all also allow _id) |
|---|---|
| Patient | identifier, name, birthdate |
| Condition | patient, code |
| Observation | patient, code, category, status, date |
| MedicationStatement / MedicationRequest / ServiceRequest / DiagnosticReport | patient, status |

Search uses single exact token matches (optional system|code), simple
case-insensitive/accent-insensitive name prefix matching, and full calendar
dates only (eq/ge/gt/le/lt); no modifiers, chained searches, repeated
parameters, comma OR, history, POST _search, or includes. _count is 1–50
(default 20); use the next link without editing it to continue. Query terms
may be visible to clients in search links; no real patient queries permitted.
Local authorization is limited to an active clinical staff role in the
staff user's home clinic. Additional multi-clinic grants and patient
application registration/consent remain future work.

## Verification
Run the new focused tests:
```sh
node --test tests/onc-phase2-http.test.mjs tests/onc-phase2-security.test.mjs
```
Run all existing unit/HTTP tests (the repository CI uses this suite):
```sh
node --test tests/*.test.mjs tests/*.test.cjs
```
Ten new test cases cover the activation gate, exact client/redirect and
audience, consent, isolation, code exchange and concurrent replay, expiry,
resource scopes, filters, signed continuation, revocation, staff suspension,
audit-before-disclosure, and reference integrity. Separate existing browser
checks in phase 1 CI timed out in inventory pricing and SignalWire screens;
baseline equivalence is not proven. Browser verification could not be
reproduced locally because Chromium is unavailable. These remain explicit
release blockers and are not attributed to or fixed by this PR.

## Certification work remaining
1. Confirm the applicable test kit and versions with the certification body;
   validate FHIR resources against the actual selected US Core profiles and
   standardized search behavior. Expand USCDI source mapping, especially
   allergies, immunizations, encounters, DocumentReference, care team,
   procedures, demographics, provenance, and screening data. Validate
   source terminologies (RxNorm, SNOMED CT, LOINC, UCUM, CVX/MVX) without
   inferring unrecorded clinical facts.
2. Design the production SMART authorization service using a standards-
   compliant, independently reviewed identity/authorization provider, genuine
   application registration, discovery, full launch flows, consent, TLS,
   key management, token lifecycle and independent security review.
3. Implement separately authorized population Bulk Data export and full
   patient/population EHI export using the phase 1 source inventory.
4. C-CDA exchange, reconciliation, applicable security controls, quality
   measures, public-health interfaces and design evidence per the roadmap.
5. Resolve browser test failures, validate in synthetic-only staging, and
   complete applicable official Inferno/ATL test procedures before making
   any certification or production-readiness claims.

References:
- FHIR R4 REST: https://hl7.org/fhir/R4/http.html
- FHIR R4 search: https://hl7.org/fhir/R4/search.html
- FHIR R4 CapabilityStatement: https://hl7.org/fhir/R4/capabilitystatement.html
- SMART App Launch 2.0: https://hl7.org/fhir/smart-app-launch/STU2/
- US Core 6.1: https://hl7.org/fhir/us/core/STU6.1/
- ONC g10 Inferno kit: https://inferno.healthit.gov/test-kits/onc-certification-g10/

**Phase 3:** See [expanded read/search, EHI and CDA preview](onc-phase3.md) for subsequent development and limitations.
