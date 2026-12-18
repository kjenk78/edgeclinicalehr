# EdgeClinical EHR

A browser-based, fictional-data prototype for outpatient electronic health records and practice management.

**Development preview only.** No production authentication, server-enforced authorization, multi-tenant database, real e-prescribing, clinical integrations, or remote telehealth service is connected. Do not enter real patient information, credentials, or protected health information.

## Run locally

The site is static and has no build dependencies. From the repository root:

```sh
python3 -m http.server 8080 --directory dist
```

Open http://localhost:8080 in a browser.

- Staff sign-in: `/#staff-login`
- Patient portal sign-in: `/#patient-login`
- Administrator preview: `/#admin-login`

Staff and patient preview accounts are tied to their assigned clinic. The organization administrator can manage sample clinics, staff account assignments, portal access, and permissions. Login and password recovery are simulations, not security boundaries. Demo records persist only in the current browser's local storage.

## Files

- `dist/index.html`: pre-login website and dedicated access screens
- `dist/style.css`: website styles
- `dist/app.js`: login selection and website interactions
- `dist/workspace.html`: EHR workspace and fictional-data workflows

For static hosting, configure the publish/output directory as `dist`. Repository publication does not make the EHR ready for use with real clinical data.

## Before clinical deployment

Implement and independently validate production identity and multi-factor authentication, server-side tenant isolation and role-based authorization, protected database and file storage, audit trails, backups, secure integrations, and applicable privacy and compliance requirements. Establish vendor agreements and operational safeguards before handling any real patient data.
