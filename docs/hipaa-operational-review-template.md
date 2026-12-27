# EdgeClinical HIPAA operational review and risk assessment (working template)
**Not yet approved.** This is a starting document for the practice privacy and
security officers, not a completed risk analysis or an assertion of HIPAA
compliance. The owner reports that Google Cloud and all vendor BAAs are signed;
retain copies, verify scope and review periodically. Do not include PHI,
passwords, tokens, infrastructure secrets or copies of vendor contracts here.
Keep completed evidence in a restricted compliance workspace.

## Approval and scope
Organization: [legal entity] · Security officer: [name/role] · Privacy officer:
[name/role] · Approved by: [name] · Effective date: [date] · Next review: [date].
Systems included: production/staging EHR, databases, backups, patient portal,
workstations, administrator console, communications, telehealth, eRx, billing
and other data processors. Record data flow, permitted users, service and
contract, location, retention, deletion and responsible owner for each.
Check other applicable federal and state requirements and special categories
such as separately maintained psychotherapy notes and, if applicable, 42 CFR
Part 2. Review before material changes, and after incidents.

## Risk register (initial findings; assign owners and validate)
Score likelihood/impact based on actual assessment (not pre-filled). For each
row record existing controls, threat/vulnerability, likelihood, impact,
residual risk, corrective action, owner, due date, evidence and acceptance.
No risks should be marked resolved based solely on repository tests.

| Risk / scenario | Evidence or proposed safeguard | Verification |
|---|---|---|
| Staff sees excessive data or edits outside role | Server permission checks, clinic scopes, scan categories, audit | Paired fictional staff roles across two clinics; inspect payload and endpoints |
| Patient receives draft or hidden data | Portal server projection, immutable clinical and financial fields | Verify release/withdrawal, direct API requests, stolen or hidden URL, mobile |
| Stolen credentials or revoked account remain usable | Individual login, Identity Platform claims/account checks, inactivity, TOTP rollout | Test enabled MFA, account disable/reset, active browser and recovery |
| Unauthorized exports or disclosure | Admin-only migration, explicit authorized release, workspace/scan server audit | Verify permissions and report; secure handling/transfer |
| Outage, deletion, ransomware, account loss | Native PITR and scheduled daily/weekly backup plan, restricted admin role | Verify live settings, restore test, measured recovery |
| Third-party processing without proper safeguards | Owner reports executed vendor BAAs | Retain agreements, scope, authorized services and data-flow inventory |
| Patient access request, amendment or disclosure accounting missed | Assigned privacy officer and documented request system | Test timely request fulfillment; verify dates and restrictions |
| Security logs or alerts incomplete | Server-mediated disclosure log plus security monitor | Review sample, log integrity, retention, failed-write alerts |
| Cloud configuration, access/IAM or leaked secrets | Managed identity, scoped roles, TLS/encryption configuration | Review production identity, secrets, logging, backups and cloud settings |
| Workforce/device/laptop misuse or physical breach | Training, unique accounts, access authorization and termination | Confirm encrypted devices, secure screen/lock, restricted workspace |
| Software change introduces data or access defect | Staging with fictional data and regression release gate | Document code review, deployment and end-to-end verification |

## Operating procedures (adopt after review)
- **Access and minimum necessary:** Grant individual accounts for assigned roles
  and clinics with manager approval; prohibit shared accounts. Reassess access
  at role changes and periodically. Disable departing users and revoke identity
  sessions promptly. Use explicit temporary access only with documented basis,
  authorization, expiration and review. Document and test emergency access
  so needed patient care continues in an outage; log emergency access and
  review afterward.
- **Workforce/device security:** Require appropriate MFA, screen lock, encrypted
  managed workstations and protected credentials, secure network and no local
  PHI on unapproved devices. Train before granting access and on updates.
  Report misdirected data or suspicious access immediately. Document
  sanctions consistently and prohibit sharing of authentication codes.
- **Information release and patient rights:** Verify identity and legal
  authority before access or disclosure; record lawful basis, scope, recipient,
  destination and date. Follow applicable Privacy Rule access, amendment and
  accounting deadlines and documented exceptions; portal settings must not
  be used to deny a lawful access request. Designated privacy officer reviews
  sensitive records. Deliver records through approved secure channels.
- **Security incident / breach response:** Record identified time, reporter,
  affected systems, nature and scope without exposing data further. Escalate
  promptly to security and privacy officers, contain without destroying
  evidence, preserve audit logs, assess applicable breach risk and required
  notifications/timeframes, document decision and corrective actions.
  Notification obligations vary by breach, contracting parties, state and
  applicable rule; obtain compliance/legal guidance when necessary.
- **Continuity and restoration:** Set measured recovery point/time objectives,
  operate the approved native backup/PITR schedule, monitor alerts for failed
  or stale backups, run a protected restoration exercise at agreed intervals,
  and keep emergency clinical downtime procedures accessible. Reconcile
  records after restoration. Never restore over the live database in a test.
- **Vendor/BAA oversight:** Retain signed agreements in restricted storage,
  verify covered products, authorized access and permitted use, security
  measures, incident reporting, return/destruction, subcontractors, and
  remedies. Review new integrations before activation; do not route ePHI to
  an unapproved service.
- **Audit and access monitoring:** Review abnormal sign-in/disclosure alerts
  promptly and log disposition, responsible reviewer/date; periodically sample
  access and permissions. Protect server audit and cloud logs against
  unauthorized changes. Set retention based on legal and operational
  requirements and approved policies; do not conflate six-year HIPAA
  documentation retention with all patient medical record retention.
- **Change control and evaluation:** Use secure development and staging with
  fictional records; test access across roles, clinic boundaries, data
  integrity, recovery and security regressions. Approve controlled release,
  roll back safely if needed and repeat risk analysis after material changes.

## Evidence log
| Control | Evidence location (restricted) | Reviewer | Date | Result / open action |
|---|---|---|---|---|
| Google Cloud and vendor BAAs | [location] | [role] | [date] | Owner reported signed; verify copies/scope |
| MFA and deprovisioning | [location] | | | Pending real tenant test |
| Backup configuration and restore drill | [location] | | | Pending verification |
| Production encryption/IAM/secure integration settings | [location] | | | Pending verification |
| Technical and independent security evaluation | [location] | | | Pending review |
| Workforce training and procedure approvals | [location] | | | Pending sign-off |
| Risk assessment and corrective action register | [location] | | | Pending completion |

HHS Security Rule and risk analysis guidance:
https://www.hhs.gov/hipaa/for-professionals/security/laws-regulations/index.html
https://www.hhs.gov/hipaa/for-professionals/security/guidance/guidance-risk-analysis/index.html

This draft needs organization-specific approval and evaluation. It does not
substitute for professional HIPAA advice or an independent security review.
