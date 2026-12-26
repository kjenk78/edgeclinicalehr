# EdgeClinical practice migration exports (package version 1)

**Universal migration format (recommended)** is a ZIP package that combines interoperable clinical data with tabular data, readable records and original attachments. It is not a claim that every receiving EHR can automatically import every field. The administrator should obtain the receiving vendor's import specifications and validate a fictional or appropriately authorized pilot before a real migration. EdgeClinical's native full backup is a separate disaster-recovery/restore format.

## Where to use it
Administration → Records & migration → Export records. Organization administrator only.
- Universal migration, current clinic: selected clinic at time of export.
- Universal migration, all clinics: explicit organization-wide scope. Do not give this to a single clinic unless authorized.
- FHIR R4 bulk clinical files: per-resource-type NDJSON plus clinical note/form text and documents, current clinic. It deliberately does not include source JSON or billing tables.
- CSV migration tables: CSV, native source rows and attachments, current clinic. No FHIR files.
- Original native organization/clinic JSON backups, FHIR clinical subset JSON Bundle and demographic CSV remain available.

Exports are generated on the administrator's device. The ZIP is **not encrypted**. Do not email it or use a public file-sharing link. Use an approved encrypted transfer channel, secure managed device, documented authorization, and secure disposal per organizational policy. There is no automatic transmission to a vendor.

## Archive structure and data dictionary

| Path | Description |
|---|---|
| README.txt | Format, handling and recovery limitations |
| manifest.json | Package version, export time, clinic scope, counts by source collection and FHIR resource, file paths/byte counts, signed-note count, scan count, references requiring reconciliation and explicitly excluded data |
| fhir/*.ndjson | FHIR R4 (4.0.1) base resources; one resource type per file, one UTF-8 JSON resource per LF-delimited line. Not the FHIR asynchronous Bulk Data API. |
| csv/patient-index.csv | Native patient ID (external_id), clinic ID, package FHIR ID, name, date of birth, sex, phone, email and address |
| csv/*.csv | Top-level source rows, one row per original record; column names are source keys. Patient subtable files include medication, vital, vaccination, screening and intake rows. Nested values are JSON text, binary attachments are represented separately, formula-leading cells are escaped with a leading apostrophe for spreadsheet safety. Consult exact source JSON; do not use spreadsheet-truncated text as a source of truth. |
| clinical/p-N/note-N.txt | Stored immutable signed note text, original identity/date, signature timestamps, medication snapshot when available and attributed signed addenda. Pending/returned workflow state is labeled; masked and drafts are not presented as signed migration notes. A legacy note without a frozen body is reported in the manifest and preserved only in source modes. |
| clinical/p-N/form-N.txt | Signed form receipt text, responses, signer, date and stored hash. Exact form/signature record is retained in source modes. This is not a print-faithful signed form PDF. |
| attachments/p-N/file-N.ext | Exact original bytes for uploaded/scanned and supported embedded documents. Internal paths are generated; original names, identifiers, category, MIME, dates, byte size, source and available hash are in attachments/index.csv and source/attachment-index.json. Inventory or unlinked files use attachments/practice. |
| charts/index.html and charts/p-N.html | Universal mode only: local, escaped HTML chart summary and links to signed text/documents. Not the original EHR print layout or a complete clinical record by itself. |
| source/records.json | Universal and CSV modes: original selected-clinic patient, appointment, note, order, prescription, injection, messaging, forms, record release, billing and inventory rows. Drafts, masked and archived note records retain their original statuses and must not be imported as final. No auth accounts, staff access credentials, organization secrets or raw external migration archives. |

FHIR IDs are package-local and unique within their resource type. Patient IDs and source identifiers must be reconciled by clinic and native ID, **not** by name. FHIR Patient.identifier contains the original native ID. All org/patient/encounter/provider references point to mapped resources within the package. DocumentReference URLs refer to files at the archive root; a receiving system must resolve those paths or copy bytes into its own document store. FHIR resources cover Patient, Organization, Practitioner, Condition, AllergyIntolerance, MedicationStatement, MedicationRequest, Measurement/Result Observation, Immunization, Encounter, DiagnosticReport, MedicationAdministration and DocumentReference, when corresponding source values are present. Unknown status is retained as unknown; no payer claim, clinical interpretation or diagnosis is inferred. CSV/source contain richer local fields, financial details and unmapped material. No claim submission or chart change occurs.

## Verification and limits
- The export first flushes pending local changes and fetches the current administrator workspace snapshot. For accurate cutover counts, arrange a stable migration period; Firestore and paginated attachments are not a single transactional backup. Abort if the fetched scan population/count changes, a file is missing or a duplicate/out-of-scope scan is detected. No incomplete ZIP is intentionally downloaded.
- ZIP uses uncompressed ZIP32; the builder fails explicitly at 700 MiB of file content or 65,535 entries. For larger organizations, export one clinic at a time or arrange a managed out-of-band export. Do not assume a partial download succeeded.
- Vendor-held data, separately stored operational data, audit/security configuration and original migration archives require the native backup or separate authorized export. This is not a certified 170.315(b)(10) complete EHI export and is not verified against every destination's US Core profile/validation requirements.
- Reconcile clinic/patient counts, signed note counts, checksums and attachment index, charges/payments and unmapped records. Confirm that the receiving vendor can import the exact package and distinguish drafts/masked records. Test with fictional data first. Do not change the original EHR or mark it migrated until verified.

References: https://hl7.org/fhir/R4/ · https://hl7.org/fhir/uv/bulkdata/STU2/ · https://healthit.gov/test-method/electronic-health-information-export/
