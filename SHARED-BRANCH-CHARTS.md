# Shared patient charts for grouped clinics

## Optional setup

Organization administrator → Clinic & team settings → Shared branch patient
charts → Manage group sharing. Off by default. Select at least two existing
active branches within the same group and confirm authorized data sharing.
New/unselected/suspended/ungrouped branches are not automatically included.
Disabling sharing immediately blocks further cross-branch search and history
API requests and retains local records and links; administrator can unlink
while sharing is disabled if the local chart is still in the group.

In each clinic's staff access setup, administrators can independently grant:
- **Branch-wide patient search**: allows minimum identifying information in the
  group search, search by name/DOB/phone/ID and (with registration rights)
  verified identity linking for a booking. No remote note-reading permission.
- **View linked branch clinical records**: requires local clinical chart access
  as well. Allows read-only clinical history of explicitly linked identities.
  Does not allow remote edits, signing, prescribing, dispensing or billing.
Neither permission is included in staff roles by default. The organization
administrator retains their existing oversight access. Standard clinic-scoped
MFA/session/network checks still apply to the current clinic session.

## Staff workflow

In a staff appointment popup, Search all participating branches uses the
authorized group directory. Existing local aliases are reused. For a remote
patient, verify DOB and the phone's last four digits, and explicitly confirm
identity/authorization. A matching existing local chart must be selected (no
duplicate creation); a new local registration alias contains demographic
details only, not copied clinical records, consents, portal access, insurance,
notes, attachments or payment information. Verify local contact information,
consent and registration details. Existing charts can also be linked from
their chart banner. Admin can unlink incorrect links with an audited reason.
Same-clinic duplicate-chart merging requires unlinking first, then reviewing
and re-linking the kept chart. Never fuzzy-match or auto-link records.

Clinical history is read-only from source sites, showing source allergies,
diagnoses, medication lists, recent reported results and recent signed
encounters, with individual signed note viewing. Drafts, masked encounters and
recognized specially restricted/psychotherapy records are excluded; data
segmentation is not a substitute for verifying legal authority, any applicable
consents, patient restrictions, and actual source chart classifications. A new
local registration alias starts with unreviewed/unknown clinical data, so
clinicians must review other locations' current records and reconcile locally
before care. The module does not automatically reconcile, import or overwrite
clinical lists, share chart attachments, or change patient portal access.
Billing, dispensing, inventory, visits, EPCS and reporting remain at the
originating location. Existing appointment availability and overlap checks
remain clinic-local; cross-site booking conflict prevention is not added.

Chart banners show active other-branch location(s), not staff login identities.
A 30-second browser heartbeat with a 90-second expiration handles closing or
crashing. Presence reads are limited to group-authorized staff; expired
presence is cleaned on subsequent access. Source signed notes remain immutable.
An active same-encounter editing lease binds user, browser tab, patient and
clinic; version-conditional writes guard lease acquisition and note update in
one Firestore commit, reject another tab's conflicting saves, and release on
close or expiry. A stale browser must reload; a failed lease is not overridden
by the client. Different locally owned encounters remain independently editable.

## Release validation

All testing uses fictional records and mock storage. The dedicated sharing
settings/identity-link/site collections are not part of the current native
migration ZIP; include them in authorized disaster backups. Validate managed
Firestore preconditions, branch removal/revocation, patient-specific
restrictions, actual least-privilege staff roles, separate entity agreements,
two concurrent clinic workstations, and clinically safe reconciliation before
clinical rollout. No existing groups are enabled by this code update, no
patient records are automatically linked, and no deployment or external
data sharing is performed. Public patient self-booking remains clinic-local
(no group directory disclosure to patients).
