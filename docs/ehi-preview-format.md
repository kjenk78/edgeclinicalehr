# EdgeClinical EHI engineering preview — JSON format version 1

Status: **fictional data, incomplete, not certified**. This version is
documented in the repository only. The required public documentation URL has
not been published and is explicitly null. This format is neither a patient
release/DRS policy, a migration/restore specification, nor FHIR Bulk Data.

## Encoding and envelope
The file is UTF-8 JSON, MIME application/json, extension .json. Top level:
| Field | Type | Meaning |
|---|---|---|
| format | string | edgeclinical-ehi-engineering-preview |
| version | integer | 1 |
| preview | boolean | true |
| complete | boolean | false, always |
| generatedAt | ISO UTC timestamp | Generation time, not clinical encounter time |
| clinic | string | Local clinic ID, authorized home clinic only |
| scope | string | single-patient or clinic-population |
| formatDocumentation | object | repositoryPath and publicUrl (null until publication) |
| warnings | array of strings | Incomplete scope, missing public docs, non-snapshot preview and review notices |
| patientCount | integer | Number of patient packets, not the entire product population |
| patients | array | One packet per included patient |

Each packet has patientId (local chart ID), records, screenings, attachments,
and manifest. Records are ordered by collection/index document ID after the
chart record; population patients are ordered by local ID. IDs are local,
clinic-scoped references. No guarantee of snapshot consistency or a complete
record universe. No data import is supported.

### Records
Each object has collection (source workspace collection), id (local record
ID), data (selected existing JSON fields), and sha256 (lowercase hex hash
of the UTF-8 bytes of the JavaScript compact JSON.stringify(data) in its
emitted property order). This hash applies to the exported projection,
not the original full storage record and not a signature. Values retain
original JSON types, local dates, raw text and recorded statuses. No
inferred clinical values. The code's explicit field selectors in
lib/ehi-export-preview.mjs (chartFields, fields, signedFields) are the
authoritative v1 field list. Missing optional fields stay absent, rather
than being invented or replaced by null.

Selected sources:
- patients: identity/contact, recorded demographic, insurance/guarantor,
  emergency contact fields, allergy and diagnosis information, chart
  medications, vitals, vaccine/injection history, clinical history, intakes
  and screenings, select communication consent fields. Inline docs use
  the separate attachments array. Patient portal/security access settings
  and arbitrary fields are omitted.
- appointments, notes, orders, rxOrders, dispenses, nurseNotes: selected
  clinical, scheduling and medication source fields, including selected
  draft and frozen note data and recorded signature/addenda fields.
  Masked note content is not included, even when a note is retained in the
  legal record. Frozen note identity is reduced to the verified patient ID.
  No private psychotherapy-note classification or comprehensive legal
  release determination is established.
- claims, patientCharges, patientPayments, patientCredits, financeDocs: selected
  patient-level financial data, including selected invoice/superbill line snapshots; not full claims transmission/control
  files, payment instrument details, or platform subscription records.
- reminders, tasks, officeRequests: selected patient-related fields.
- signRequests, signedForms: selected metadata, text form body, signatures,
  responses and recorded original source hash if present. Original signed
  file bytes and arbitrary request/form payloads are not covered; the
  original signed-form hash is not a hash of the partial exported projection.
- smsLog: selected send/delivery metadata only, not raw messages or errors.

All other workspace collections remain deferred, even when they carry a
patient index. These include release packets, archived notes, threads,
unmapped financial document fields/files, and migration archives. The Phase 1 inventory
contains the current candidate and relationship/security source
classifications. All records must have matching stored and embedded
patient/clinic and storage identity. Conflicting nested identity keys
(patient, patientId, patient_id, clinic, clinicId, clinic_id) deny the
entire preview. The nested sanitizer omits names associated with
credentials, authorization, links/URLs, raw data, IP/user agent, and
prototype names; this conservative filter is **not** complete protection
against secrets embedded in arbitrary free text or encrypted/encoded
values, and it can omit non-secret field names. Never use with live data.

### Standalone screenings
screenings entries: {id, data, sha256}. The id matches the stored
screeningSubmissions key, scope and appointment. Data contains only
selected kind/version, patient/appointment/encounter, source, dates,
review, answers/responses/score/results/other recorded selected fields.
No questionnaire access link, access secret, or verification history.
No rescore, terminology assertion or inference. The hash uses the same
exported-data procedure.

### Attachments
Each object: {source, id, metadata, status, file?}.
source is patients.docs (inline document) or scanIndex (separately stored
scan). metadata is selected existing filename/category/content type/size/
date/upload or deletion history. File status is included,
missing-or-invalid, or deleted-tombstone. The file object, when included,
has contentType, encoding="base64", size (decoded byte count, integer),
sha256 (hash of decoded bytes), and data (canonical padded base64 of the
existing bytes). Inline files may be PDF, JPEG, PNG, or UTF-8 plain text
up to 1 MiB. Scan files are matched by their exact verified index ID and
source size/hash up to 600 KiB. Basic file content signature/encoding is
checked; these are not malware or clinical image validation.
Missing/corrupt files are not silently declared valid. Deleted files
receive metadata only, never reconstruction. Unindexed/orphaned files,
form-file bytes, external links/storage and migration chunks remain a
coverage gap.

### Manifest and limits
manifest.records maps every workspace collection in the source inventory
to classification, status (selected-fields or deferred), observed (rows
with that patient/clinic index) and included (projected record count).
Zero observed is not a full-source absence assertion.
manifest.serverStores maps each additional inventory source to
classification and status (deferred unless selected screening or scan
index/verified file treatment). Counts are included for the three
examined server stores where applicable. Deferred stores are not scanned
or counted as complete. A source can be partially included and still
omit fields; both envelope and manifest remain incomplete.
recordCount, screeningCount, attachmentCount, credentialNamedFieldsOmitted
(count of filtered nested field names, not all unselected fields), and
issues (e.g. MASKED_NOTE_CONTENT_DEFERRED, INLINE_DOCUMENT_MISSING_OR_INVALID,
SCAN_FILE_MISSING_OR_INTEGRITY_FAILURE) are explicit. Classification
describes engineering review, not a legal DRS decision.

The pilot bounds one home-clinic population to 20 patients, to 1,000
indexed record rows and 1,000 screening rows per patient, and 100
inline/scan attachment entries per patient. The total serialized JSON
limit is 8 MiB, in addition to per-field/depth/node safeguards. Conflicting
scope, invalid records or exceeded bounds reject the request rather than
returning a silently truncated export. No resume, streaming, encryption
at rest, snapshot consistency or production transport is implemented.
Restricted role and local gates must remain enabled; audit failure
prevents disclosure. Only fictional patient fixtures are supported.
