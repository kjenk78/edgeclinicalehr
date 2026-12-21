# EdgeClinical Telehealth — LiveKit integration pilot

## Scope and release gate

This draft implements a two-person browser video pilot using a separately hosted LiveKit server. It is **not approved for live clinical use**. The EHR stays on Cloud Run; the media server needs a separate VM with UDP/TURN connectivity. No Cloud resources have been created by this release. No accounts or credentials have been provisioned.

Without the explicit staging configuration below, the currently deployed camera-check workflow remains unchanged. The pilot UI is only advertised to a signed-in account in a configured test clinic. Joining needs an actual individual account (no administrator/role preview), a matching scheduled telehealth appointment, enabled portal access, and a specifically allowlisted **fictional** patient. The clinic time zone controls the same-day access window (15 minutes early through scheduled duration plus 30 minutes). Duplicate provider names fail closed because the existing scheduler stores provider names instead of unique provider IDs. Patient-facing links are not public bearer tokens: the patient signs in and selects their own appointment in the portal.

No microphone or camera is started without the user's separate device-control click. The provider opens the test room in the encounter; the allowed patient can join from upcoming appointments. The panel can remain attached while the clinician switches between the same patient's encounter and chart. Navigating outside that encounter/chart or patient portal disconnects the local room; authentication and appointment access are rechecked every ten seconds while connected. The clinician can end the test room, closing admissions and requesting LiveKit room deletion. The room service uses an opaque random room identifier, random participant identifiers and short-lived least-privilege grants. Calls are limited to camera and microphone. No patient name, birth date, clinical notes, chart identifier, recording, transcript, or billing event is sent to the video service by the integration. The actual audiovisual media can of course contain sensitive information; this is why **fictional data only** is mandatory for the pilot.

## Staging setup

1. Use an isolated Google Cloud staging project, distinct from the live EHR and live Firestore database. Create fictional test clinic, staff and patient records only. Ensure the two accounts can sign in separately, portal appointments are allowed, and the scheduled provider name resolves to one active clinician.
2. Provision a dedicated LiveKit VM using the [official VM deployment guide](https://docs.livekit.io/transport/self-hosting/vm/) and [firewall requirements](https://docs.livekit.io/transport/self-hosting/ports-firewall/). Pin a tested server release; do not use a development server or default credentials. Use a dedicated DNS name, valid HTTPS/WSS certificates, private administration access, and TURN/TLS for restrictive networks. Keep the LiveKit administration keys in Secret Manager. The user must approve VM creation and ongoing cost before provisioning.
3. Build the staging EHR image with Docker build argument `INCLUDE_TELEHEALTH_SDK=true`. The optional build step fetches the exact LiveKit JS package version 2.25.0; it serves the SDK from the EHR origin, not a browser CDN. Verify registry provenance and package integrity, inspect the built bundle, and review dependencies before enabling. Ordinary production builds leave this argument false and have no new npm dependency. Neither the npm stage nor real media server compatibility has been tested in the development environment.
4. Set the following EHR environment values **only in isolated staging**, with key/secret injected through Secret Manager (not source control, logs, screenshots, or chart records):

| Variable | Purpose |
|---|---|
| EDGE_TELEHEALTH_PILOT | true, explicit opt-in |
| EDGE_TELEHEALTH_TEST_CLINICS | comma-separated fictional clinic record IDs |
| EDGE_TELEHEALTH_TEST_PATIENTS | comma-separated fictional patient record IDs |
| EDGE_LIVEKIT_URL | WSS origin of the dedicated test media server |
| EDGE_LIVEKIT_KEY | separate staging API key |
| EDGE_LIVEKIT_SECRET | staging API secret (at least 32 characters) |

5. Start a fictional telehealth appointment using the clinician account. Click Start telehealth video, confirm the fictional-data disclaimer, then open the test room. The patient must independently sign in and select Join video pilot from their upcoming appointment. Check that a waiting patient cannot enter before the provider opens the room; test both device toggles, browser permissions, restrictive networks, mobile Safari/Chrome, same-patient chart switching, failed connection handling, disconnect, and explicit room ending. Do not enable a live clinic or add real patients to the allowlist.

## Automated validation

`node --test tests/telehealth-pilot.test.mjs` covers mocked LiveKit room-service requests, HMAC token verification, scope enforcement, deny-by-default configuration, suspension, duplicate providers, timing, no unexpected privileges, ending, failure behavior, and private state. This verifies local application logic only. No LiveKit server was provisioned or connected and no live camera/mic or mobile browser test was run. The media client, optional Docker SDK installation and two-device connection remain staging acceptance gates.

## Production work still required

- Replace legacy name assignment with a unique, server-controlled provider ID; audit appointment and chart mutation authorization across all account roles.
- Complete formal telehealth identity, consent, escalation and patient location workflows; implement short-lived single-use invitation and waiting/admission controls if portal-free visits are required.
- Enforce server-side expiration, forced disconnection on cancellation/suspension/sign-out, revocation of previously issued grants and cleanup/reconciliation of failed/orphaned rooms. Client polling is not a security boundary; an already signed LiveKit token may be valid for up to 60 seconds, and expiry alone does not disconnect existing media sessions. Do not enable production based solely on this pilot.
- Complete resilient multi-node deployment, capacity/load testing, TURN fallback, reliability monitoring, audit/event retention and access review; validate reconnection and browser compatibility.
- Complete a HIPAA risk assessment, covered services/BAA verification, configuration review, privacy/security testing, least privilege, retention and disaster recovery. Confirm clinical requirements with the responsible organization. A vendor BAA alone does not make the application compliant.
- Add optional group sessions, secure invitations, usage reporting and provider-specific subscription controls in later work. Screen sharing, recording and transcription are explicitly not enabled in this pilot.

## Rollback

Keep the previous working application revision. Leave EDGE_TELEHEALTH_PILOT unset or false for production and during any incident. For an incident in staging, revoke/rotate the test media keys, stop the isolated LiveKit instance, and terminate existing sessions at the media layer; removing the EHR environment flag alone cannot close a connection already established. Restrict and manage the private telehealthPilotRooms collection and its retention separately from existing general chart exports.
