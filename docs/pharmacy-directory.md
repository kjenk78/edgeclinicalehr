# Pharmacy directory and preferences
The prescribing, staff registration, and patient portal workflows can search CMS NPPES
(NPI Registry API v2.1) by pharmacy name and optional city/state or ZIP. Search requires
an authenticated workspace session. The server sends only explicitly entered search
terms and location filters, not patient/chart/user IDs. Results are cached for 15 minutes;
a rate limit and timeout protect the service. Directory results include active NPI-2
pharmacies, practice locations, DBA names, NPI, phone, fax and classification where available.
Manual entry remains possible when no matching record is returned or the service is down.

- Staff can select a patient preference during registration or when editing demographics.
- The prescription draft uses the patient's preference unless an existing draft or refill
  request has a different destination. Select another location for just that prescription,
  or explicitly opt in to update the patient's preference. The order stores a location snapshot.
- The patient portal includes a preferred-pharmacy editor when enabled in portal visibility.
- Administrators and clinic subadministrators can maintain up to 30 favorites per clinic.
  Staff may use their clinic's favorites. Public self-registration offers optional manual entry.
- The eNavvi confirmation still requires the clinician to record where the prescription
  was actually sent. This directory does **not** establish NCPDP identity, e-prescribing
  network participation, pharmacy licensure, dispensing availability, or successful delivery.
  Confirm the destination in eNavvi before sending. No automatic eRx transmission is added.

Official API reference: https://npiregistry.cms.hhs.gov/api-page
Mock mode uses fictional directory rows, never live pharmacy data. Validate clinical
workflows, network destination matching and production access before releasing the pilot.
