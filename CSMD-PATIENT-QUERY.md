# Update 31 — Tennessee CSMD patient report entry point

This is the patient-history retrieval workflow, not the existing dispenser reporting
(SFTP/ASAP) pilot. Tennessee's approved PMP Gateway is a proprietary Bamboo Health
service. The dispenser uploader account is not a Gateway credential.

## Implemented
- Individual authenticated provider accounts see a CSMD report button within the
  phentermine safety / controlled substance tile, medication chart, and a compact
  encounter section when the weight management tile is absent or hidden.
- Server checks active staff identity, clinic assignment, patient scope, and (if
  supplied) visit/patient/provider linkage. Non-provider delegates and organization
  admin accounts cannot perform the readiness action. Opening the modal does not
  mark a PDMP check or a review complete.
- The modal confirms patient context, clearly reports that no query has been sent,
  and offers a direct link to the official provider portal without passing patient
  identifiers or credentials to the portal.
- Each readiness action stores a minimal server-side audit event separate from
  records synced to the workspace. It records not connected, not successful lookup.
- Settings → Integrations has a PMP Gateway enrollment/planning card and official
  enrollment and state guide links. It does not accept secrets or activate live access.
- The existing weight-management manual review field no longer defaults to the visit
  date; only explicitly entered valid dates accompany the clinician's review attestation.

## Pending the vendor/state
1. Request onboarding as a new EHR technology vendor and clinic customer at
   https://connect.bamboohealth.com/ (support: pdmpintegrations@bamboohealth.com).
2. Obtain the approved TN Gateway agreements, pricing, developer interface specification,
   test environment and vendor-defined secure credentials. Only authorized owner signs.
3. Map verified individual registered providers (including professional license, DEA
   and NPI when applicable), site authorization and verified patient identity fields.
   Current patient records include a combined name, so do not automatically guess first
   and last names for matching. Confirm the mandated identity matching and care relationship.
4. Implement the actual vendor adapter using only authenticated server-to-server requests
   according to the approved spec; use Secret Manager, avoid logging identifiers or
   report payloads, enforce per-provider permissions and exact patient scope, timeouts,
   error/no-match and ambiguous-match handling, audit requests, and approved viewer.
5. Validate with fictional/sandbox patients, verify vendor/state requirements for
   report viewing, retention, printing and documentation, and complete approvals before
   production. No raw reports in generic chart sync, browser storage, analytics, or logs.
6. Confirm current cost; older TN information described funding through Dec 31, 2025,
   not a guarantee of free service in 2026.

Official state guide: https://www.tn.gov/content/dam/tn/health/documents/Welcome-Packet-TN.pdf
Provider portal: https://www.tncsmd.com/

No live integration, credential collection, third-party calls, fabricated source report,
or legal compliance certification is provided by this readiness update. Manual access remains
the only actual report path until vendor onboarding, testing and authorization.
