# Clinic video and scanner workflow release

## What this update changes

- Telehealth setup appears for organization administrators on each active clinic in Settings > Clinic & team settings and Administration > Administrator console.
- The new private clinic setting can disable video, keep the existing configured patient restriction, or explicitly enable live appointments within a cloud-provisioned clinic. Server authorization still checks the specific clinic, patient, appointment, role/identity, status, consent and appointment window. It does not enable unprovisioned clinics or remove the master Cloud Run video switch.
- An administrator who also sees patients can select their own active scheduling provider identity. The selection is bound to the authenticated administrator UID and email. A provider with another staff member's email, an ambiguous name, or an inactive roster entry cannot be adopted. Portal users and direct DOB-verified visit links use the same server-side clinic setting.
- The encounter no longer opens a misleading local camera preview when a real login cannot start a video room. A patient can wait for the clinician to open the room. Valid polling no longer consumes the public form/DOB attempt limit.
- The scanner module explains the actual signed-installer release gate and distinguishes canceling the folder chooser from a missing manager or missing browser permission. The patient Documents tab offers **Add scanned file** with no native installation required; the same document review, category, patient verification and authorized storage are used. Scan ID/insurance/document continue supporting an already installed compatible manager.

## Deploy to the existing live service

Use the normal reviewed GitHub merge and established Cloud Run release process. Do not create a second clinical database, change IAM, change service account, replace secrets, or change authentication or clinic data. Retain the previous ready revision and verify the new revision before directing traffic.

The existing project and service used by the repository's operational scripts are:
- Project: `project-69efb839-3564-4954-bd5`
- Region: `us-central1`
- Service: `edgeclinical-ehr-preview`

After merging and updating the authorized Cloud Shell checkout to the reviewed main commit, run the read-only check:
```bash
bash scripts/telehealth-check.sh
```
It prints configuration presence, not secret values. A deployed `dist/vendor/livekit-client.umd.js` and working WSS server are required. If the clinic is not cloud-provisioned, stop and have the operator verify the correct clinic ID and add only that clinic to the allowed infrastructure list. Do not replace an existing multi-clinic allowlist, use a global clinic wildcard, or copy a staging secret into production without approval. Use approved production secret references and the existing cloud master switch. The earlier one-clinic enable script is only appropriate if replacing the existing clinic list is explicitly intended.

## Configure inside the EHR

1. Sign into the organization Administrator login. Select the intended clinic (e.g. MedWoRx).
2. Open **Administration > Administrator console**, select **Telehealth setup** in that clinic's row (also in **Settings > Clinic & team settings**).
3. Verify the cloud service is available. Choose **Enable live patient appointments** only after the responsible organization approves this clinic for production media, secures the service and executes applicable agreements. Confirm the checkbox.
4. Under **My clinician identity**, select the administrator's own active scheduled provider name. Confirm the identity checkbox. If it is absent, verify the provider is active in the clinic's scheduling roster and that no other staff account owns that name. If a separate clinician account owns it, use that account instead. Do not impersonate another clinician.
5. Save between visits: changes to access or provider assignment may close active rooms, and closures can fail if the media service is unreachable. Refresh clinician and patient sessions.
6. Using a fictional patient record, create a Telehealth appointment for the selected provider, within the normal appointment window. Open its unsigned encounter. Click **Start telehealth video**, confirm and open the real room; confirm the waiting state. On a second device open the direct emailed/texted visit link (or the authorized patient portal appointment), verify DOB if using a link, confirm and join, explicitly enable the camera/microphone on both devices. Verify remote video and audio, same-patient chart/encounter switching, ending the room and inability to rejoin a closed room. Verify a clinic with video disabled cannot create/join. Use approved clinical workflows only after the two-device and organizational acceptance checks.
7. To turn off only this clinic, set **Disable telehealth**. If necessary use the existing cloud kill switch and terminate rooms at the media server. An already issued token can remain valid briefly; local disconnect polling is not a security boundary. Check actual room termination.

## Scanner now: use existing manufacturer software

1. Use Brother iPrint&Scan or the clinic's installed manufacturer scanner utility to capture a fictional document, save as a PDF/JPEG/PNG in a private local folder (not a shared or synchronized folder).
2. In the EHR open the fictional patient > **Documents > Add scanned file**. Choose Identification, Insurance Card or another appropriate document type. Add the file, confirm patient/type/pages and final compressed output, save. Verify the chart and download. No PowerShell and no ScanInbox connection are needed.
3. For ID front/back select both image pages (up to six images), or a single multipage PDF. The scanner's existing saved-file size limit is unchanged. Keep temporary local files controlled according to clinic IT/records policy.
4. If an approved direct manager is already installed, choose **Settings > Devices & scanners > Scanner settings > Open installed Windows Scan Manager**. Select the scanner and test. Select **Connect ScanInbox folder**, paste `%LOCALAPPDATA%\EdgeClinical\ScanInbox` into its Windows address bar and select the folder. Reconnect after browser refresh. Canceling does not alter the previous connection.

## Private self-signed scanner pilot (optional)

For an IT-approved, fictional-document Windows test without Azure, follow [connector/native/PRIVATE-PILOT.md](connector/native/PRIVATE-PILOT.md). The local builder creates a 30-day non-exportable private signing key under the current user, pauses for separately approved trust, and signs the app, setup and uninstaller. The private pilot is never a public download or clinical release and does not change the server installer gate.

## Native installer release

The download is intentionally unavailable until a verified signed setup and approved SHA-256 exist. A canceled folder picker is not an installation failure. **Do not publish the unsigned CI artifact**, bypass PowerShell/Windows protections, or set the digest for an unsigned EXE.

See `connector/native/RELEASE.md` and `connector/native/ACCEPTANCE.md`. Register the organization with a publicly trusted Authenticode signing provider (e.g., Microsoft Azure Artifact Signing Public Trust Basic), finish its identity verification, then sign the application, installer and uninstaller using the approved service. Verify the signatures and timestamp/publisher as documented, perform fictional hardware acceptance, deploy the approved setup at `dist/downloads/EdgeClinical_Scan_Manager_Setup.exe` with the exact approved `EDGE_SCAN_INSTALLER_SHA256`, and verify the download from the new live revision. The no-install workflow requires none of these signing steps. Keep signing credentials/private keys outside GitHub source and untrusted PR workflows.

## Evidence and limits

Unit and HTTP checks use fictional local records and a mocked media-server API. They cannot establish a physical WIA scan, actual two-way video/audio, vendor acceptance or production compliance. Run the browser CI and Windows build checks before merging; then run the two-device and physical scanner acceptance at the clinic. The signed native installer remains a separate release gate. No actual patient records are needed for testing.
