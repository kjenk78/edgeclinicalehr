# EdgeClinical SOC 2 Readiness Initiative

Internal planning record • 2026-12-31

This initial inventory covers EdgeClinical EHR and its production operations. It is not an auditor opinion, a completed assessment or a claim that an examination is underway. The starting point is the security common criteria in the [AICPA Trust Services Criteria](https://www.aicpa-cima.com/resources/download/2017-trust-services-criteria-with-revised-points-of-focus-2022).

| Area | Starting evidence or gap | Evidence still needed | Proposed review lead |
| --- | --- | --- | --- |
| CC1–CC2 Governance and communication | Public policies and support channel | Assign owners, approve policy versions and document staff training | Management |
| CC3–CC5 Risk, monitoring and control activities | Initial inventory only | Define system boundary, risk register, review cadence and exception tracking | Security |
| CC6 Access controls | lib/mfa.mjs and staff permissions | Verify production enforcement, access reviews and offboarding samples | Operations |
| CC7 System operations | lib/privacy-audit.mjs records disclosure events | Verify retention, alert review, incident exercises and restore tests | Security |
| CC8 Change management | Pull requests and automated checks | Sample reviewed deployments, approvals and rollback evidence | Engineering |
| CC9 Risk mitigation | Cloud hosting and vendor dependencies | Verify provider scope, vendor reviews and continuity plan | Operations |

All areas remain open for operating evidence. Confirm accountable owners, record findings and remediation dates, and review status before changing public language. Keep evidence and patient data out of this repository. Revisit the badge if work stops. No attestation language without a scoped independent report.
