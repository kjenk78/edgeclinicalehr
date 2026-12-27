# EdgeClinical HIPAA security hardening and operational release gates
Date: December 26, 2026. This is a technical security release and verification
checklist, not a HIPAA certification, legal representation, or evidence of
production deployment. The owner reports the Google Cloud BAA and all vendor BAAs have been
executed. Verify covered customer/project/services, scope and subcontractor
coverage and retain the agreements in restricted compliance records. No
agreement document or PHI reviewed.
ONC certification is outside this release.

## Technical changes (review in isolated fictional staging before live)
- Patient portal: server sends only patient-approved and enabled sections,
  explicitly released signed nonmasked care summaries, released results,
  requested and signed forms, permitted messages, finance data where enabled.
  Internal/masked/draft note bodies, unreleased results and hidden clinical
  fields are withheld even if the browser is inspected. Clinic and staff
  configuration reduced to scheduling/public display data. Occupied provider
  slots are anonymous. Existing patient-facing form and documentation UI kept.
- Portal writes: all clinical and payment records and access-control settings
  remain server-owned. Patient intake answers and assigned questionnaires are
  validated/scored on the server, attributed and appended without replacing
  existing verified records. Patient threads append patient-authored messages
  only. Patient books against actual offered type, provider, duration, time,
  existing occupancy and clinic rules; UI confirms server success. Cannot
  create or edit payment entries, record releases, or previous appointments.
  Current provider availability is checked at commit preparation; cross-instance
  atomic scheduling claims remain a separate concurrency improvement.
- Staff scan access: front desk and nonclinical staff may file scans; listed
  and downloadable clinical documents require clinical chart permission
  (administrative categories remain available). Entire practice scan exports
  and restores require organization administrator. Existing admin/subadmin
  documented deletion controls remain.
- Session identity: validate mandatory signed claims and current stored
  assignment; Identity Platform account lookup checks disabled user, matching
  account email, revoked authentication time with a bounded 30-second cache.
  Identity-service outage fails closed. Workforce TOTP enrollment and sign-in
  implemented behind opt-in rollout. Require second-factor auth claim only
  after enrollment and verified staged login; no SMS/email factor substitution.
  Existing 15-minute inactivity timeout remains. No changes to Google Cloud
  settings made by this PR.
- Server independently writes append-only disclosure events for workspace
  data scopes and scan list/read/export before delivering content. Only org
  admin can read the daily paginated metadata report at /api/privacy-audit.
  Audit failures block these disclosures rather than disclosing silently.
  Existing security monitor still separately records chart-open UI telemetry
  and alerts. Audit records contain authenticated actor, scope, action, time
  and counts; no raw PHI contents, bearer tokens, or query strings. These
  records live in Firestore (not a tamper-proof archive); restrict IAM and
  configure retention and monitored access. Open workspaces recheck current access and visibility on foreground and every
  minute; hide and reload/sign out when permission changes. This cannot recall
  data already delivered into an earlier browser before privilege changes.

## Workforce MFA activation (do NOT activate without testing)
> Superseded: two-step sign-in is now run by the EHR server (`lib/mfa.mjs`) and managed in the Administrator console,
> per clinic. Leave `EDGE_WORKFORCE_MFA_ENROLLMENT` and `EDGE_REQUIRE_WORKFORCE_MFA` unset; the steps below describe the
> earlier Google-run option and must not be combined with it.

1. In the BAA-covered intended Google Cloud project, verify Identity Platform
   administrative settings, TOTP provider enabled using Google's official
   approach, verified staff email requirements, and recovery process.
2. In authorized fictional staging set EDGE_WORKFORCE_MFA_ENROLLMENT=true
   (server requirement still false). Staff/admin login offers setup; factor
   stays in their authenticator app; secret and codes not sent to EdgeClinical.
   If email isn't verified, the user explicitly requests the Identity
   Platform verification email, opens it, then signs in again. TOTP setup
   requires a fresh sign-in and code, not merely an enrollment token.
3. Test current workforce accounts, enrollment, wrong code, expired/revoked
   account, password reset, legitimate travel, staff clinic switch, downtime
   and administrator recovery. Verify a separate emergency account with
   compliant controls and authorized emergency access process. Never assemble
   or share a user's authenticator secret. Then enable
   EDGE_REQUIRE_WORKFORCE_MFA=true only when authorized operator approves.
   Patient portal login is not forcibly enrolled by that workforce switch.
4. Current Cloud Run service account must have the minimally necessary
   Identity Platform account lookup permission, not broader blanket project
   owner access. The existing setup uses identitytoolkit.admin; review
   least-privilege replacement separately. Confirm live error behavior.

## Disaster recovery: implement and verify native Cloud backups
The database is a service-backed Firestore default database; a browser ZIP
export is **not** automatic disaster recovery. Run from the intended project's
authorized Cloud Shell after preview deployment. The script never deletes,
restores in place, exports records or changes the gcloud default project.

```sh
python3 scripts/hipaa-firestore-recovery.py --project CONFIRMED_PROJECT
# After reviewing proposed chargeable settings and project identity:
python3 scripts/hipaa-firestore-recovery.py --project CONFIRMED_PROJECT \
  --apply --confirm-project CONFIRMED_PROJECT
```

Read-only output verifies PITR, delete protection, schedules, and count/latest
ready native backup. With explicit apply, turn on PITR and deletion
protection, create missing daily 30-day and weekly 84-day backup schedules,
extend shorter schedules only (never shorten or replace an existing weekly
day). Changes verified again after application. Schedule creation alone
doesn't prove a successful backup; check readiness after first scheduled
backup. Confirm IAM separation, budget, logs, monitoring and alerting.
Google backups don't include TTL policies or Firebase Security Rules.
Identity accounts, service configuration, deployment policy, vendor
credentials and any non-Firestore dependencies need separately approved
configuration recovery. Keep offsite retention according to actual record
retention risk/requirements; HIPAA policy-record retention is not the same
as clinical-record retention or recovery schedule.

Restore drill: use a test project with fictional data and confirmed source
backup; restore to a new uniquely named database, never replace default or
connect production writers. Verify record counts, chart links, signed notes,
attachments and audit history; test read-only app compatibility with restored
database and reapply security rules/TTL policies as appropriate. Document
RPO/RTO, actual restoration times, approver, results and remediation.
For the actual production database, a drill involving protected data needs
authorized secure isolation, no local download or external transmission,
restricted IAM and controlled deletion of the recovery copy.

Official reference: https://docs.cloud.google.com/firestore/native/docs/backups
and https://docs.cloud.google.com/firestore/native/docs/use-pitr

## Remaining operational release checklist (security officer / practice owner)
Mark each verified with date, responsible role, evidence and next review
date. Do not record PHI or credentials in this repository.

| Control | Status |
|---|---|
| Google Cloud signed BAA | Owner reported signed; verify agreement covers intended project and products |
| Covered services and actual production configuration: encryption at rest, HTTPS/TLS, approved regions, IAM, managed secrets, logs, exposed APIs, database rules | Verify in Google Cloud |
| Workforce MFA, password policy, deprovisioning/revocation, documented emergency access | Code supports rollout; real tenant enrollment, deployment and recovery not verified |
| Native PITR, daily/weekly backups, alert on stale backup, recovery exercise | Script supplied; actual project settings and successful restore not verified |
| Email/SMS/fax, video, eRx, clearinghouse, AI, monitoring/logging vendors | Owner reported vendor BAAs signed; retain agreements, verify product configuration and authorized data flows; disable unverified patient-data flows |
| Business associate agreements between EdgeClinical and customer practices | Signed agreements and subcontractor list required for each deployment |
| Security risk analysis of whole system, technical/physical/administrative safeguards and risk-management action register | Complete with security/privacy officer or independent reviewer |
| Workforce unique access, minimum-necessary role review, training, termination, device and workstation security, physical safeguards, emergency operations | Verify practice procedures and test |
| Incident investigation, breach assessment and notification, escalation contacts, access logs and retention | Document, exercise, and review audit/monitor completeness and IAM |
| Patient access, amendment, disclosure accounting, confidentiality notice, timely record delivery and sensitive records policies | Validate against applicable Privacy Rule, state law and professional guidance |
| Independent test of all authenticated endpoints, public secure links, integrations, role boundaries, session revocation, tenant and mobile isolation | Run on fictional staged tenant and record actual evidence; not certified by local tests |

HHS risk-analysis guide: https://www.hhs.gov/hipaa/for-professionals/security/guidance/guidance-risk-analysis/index.html
Security Rule: https://www.hhs.gov/hipaa/for-professionals/security/laws-regulations/index.html
Cloud computing: https://www.hhs.gov/hipaa/for-professionals/special-topics/health-information-technology/cloud-computing/index.html
Google covered services: https://docs.cloud.google.com/docs/security/compliance/hipaa
TOTP guide: https://docs.cloud.google.com/identity-platform/docs/admin/enabling-totp-mfa
Identity session revocation: https://firebase.google.com/docs/auth/admin/manage-sessions

No self-certification is implied. Confirm applicable HIPAA/Privacy/Security
Rule updates and national/state requirements with the privacy officer.

## Authentication activity visibility
Organization administrator access is required to inspect sign-in, blocked and failed attempts, authentication/access events and related findings. Staff receive only authorized operational activity in the workspace audit projection. Clinic-scoped security status views and emails omit authentication/access counts and findings, including mixed after-hours alerts. Owner and verified active organization administrators receiving whole-system reports retain the full audit trail and urgent alerts. No historical events are modified or deleted; previously emailed reports cannot be recalled.
