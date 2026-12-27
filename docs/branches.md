# Clinic branches and special billing

- A branch is an ordinary clinic. `branchGroups` and `branchLinks` tie clinics together; `branchRequests` holds requests. Only the organization administrator adds a branch; a subadministrator's request emails the administrator and support (`SUPPORT_EMAIL`, default support@edgeclinicalehr.com), once a day per clinic (`lib/branches.mjs`).
- Subadministrators act only on clinics where they hold that role, and only when that clinic's login-location and two-step rules pass for the session.
- Staff access reuses `clinicAccess` (one sign-in, one staff record per clinic). Removing access where a sign-in began moves its home to a remaining branch.
- Copying setup is one-time and matches by name. Patients, stock, staff, DEA numbers, keys and account numbers are never copied.
- `billingPlans` is an append-only history; the plan saved last among those already started applies. Usage & billing reads it in `lib/billing.mjs`.
