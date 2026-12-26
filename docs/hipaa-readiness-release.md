# EdgeClinical security hardening — clinical read boundaries
This is a technical safeguard release, not a HIPAA certification, legal determination, or claim of production verification. Do not enable with live PHI or merge before synthetic regression checks and role-owner approval.

## Technical changes
- Resolve the current clinic role and permissions on the server. Clinical documentation stays available to clinical roles; nursing keeps patient care and injection workflows. Explicit Encounter notes View only returns signed, nonmasked notes, never drafts or masked note bodies. Staff without this grant receive workflow metadata and, where billing/checkout requires it, the signed CPT/ICD fields, not the SOAP narrative or addenda. Explicit Clinical chart & results View only receives chart clinical fields, not authority to edit them.
- Restrict historical clinical data in the session response, including patient chart narratives, diagnoses, medications, results, screenings, prescription and injection records for roles without the needed grant. The front-desk chart banner indicates restricted clinical information rather than falsely saying no allergy/diagnosis is recorded. Keep needed identity and registration fields; provide only questionnaire completion metadata to check-in.
- Preserve server-owned fields when a restricted chart is saved, including unknown newly added fields. Preserve fresh kiosk response append semantics; existing results cannot be overwritten by restricted staff. Filter the save and preferred-pharmacy/follow-up response paths too. Clinical record edits by read-only/off roles cannot modify the stored note; existing read-only note autosave is ignored. Refuse creation/deletion, unauthorized clinical writes and edits/deletes of audit history.
- This is an incremental bulk clinical-data restriction. Scheduling/registration, care-team messaging, consents/signing, inventory, payments and reports have independent workflows. Detailed role-by-role authorization of their dedicated endpoints (including scans, export, portal data and billing documents), staff/clinic configuration fields, and session revocation/refresh behavior still require an independent assessment. No real patient data was used.

## Release tests
1. Isolated staging with fictional clinic A and B. Test authenticated accounts for front desk, billing, nurse, clinician, subadministrator with and without provider status, supervisor. Inspect response from /api/session plus save/pharmacy responses; no excluded clinical text.
2. Front desk with no grant, then encounter view only, then clinical chart view only. Verify correct banner, visible signed notes, no draft/masked records in viewer payload, no unauthorized write even when UI is bypassed. Removing grant requires logout/reload of existing sessions; do not assume previously delivered information can be recalled.
3. Register/edit fictional patient, book, check in, complete intake and assigned screening, verify older clinical records unchanged. Nurse vitals/injection, clinician sign and supervisor co-sign, billing signed encounter CPT and diagnosis linkage, patient charge/checkout and reports. Verify against app before merge. No change to production until passed.

## Remaining compliance evidence
- Organization: document a risk analysis, risk management plan, security officer, access authorization and termination, incident/breach response, workforce training, privacy policies, patient rights and periodic evaluation.
- Cloud: verify signed Google Cloud BAA and covered services, approved production and staging isolation, access logs and retention, IAM service account privileges, encryption and TLS, and test restoration/backups and disaster recovery. Verify staff MFA and emergency access procedures.
- Third parties: check executed BAAs and permitted data flows for email, SMS/fax, video, e-prescribing, clearinghouses and any AI/hosting services that create, receive, maintain or transmit PHI. Keep unverified sending/integrations disabled.
- Test and document the full security boundary, including role-based reads of every other endpoint, audit completeness, signed note integrity, access revocation, offline/cache behavior and backup/restore. Independently evaluate before expanding clinic access or migrating real records.

Official references: https://www.hhs.gov/hipaa/for-professionals/security/laws-regulations/index.html
https://www.hhs.gov/hipaa/for-professionals/privacy/guidance/minimum-necessary-requirement/index.html
https://docs.cloud.google.com/docs/security/compliance/hipaa
