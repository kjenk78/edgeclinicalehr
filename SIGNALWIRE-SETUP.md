# SignalWire – clinic-scoped SMS deployment

This increment adds a SignalWire Compatibility REST API sender to the existing SMS system. It does not replace the Twilio settings, create a SignalWire account, purchase a number, register a campaign or automatically enable patient texting.

## 1. SignalWire account setup

In the SignalWire dashboard (https://my.signalwire.com/), check the Space and select the project for the clinic. Use a dedicated SMS number. Register the business and the specific non-marketing appointment reminder and secure-link campaign with The Campaign Registry for a US local number, or complete toll-free verification for a toll-free number. Do not send live texts until it is approved. See https://signalwire.com/docs/platform/messaging/campaign-registry/registration.

Under API Credentials, create a token limited to Messaging and obtain the project's signing key. Do not enter either secret in GitHub, the EHR browser or chat. Ask SignalWire about BAA coverage and fees for the applicable SMS, log and webhook use (https://signalwire.com/docs/platform/compliance/hipaa). Obtain the clinic's privacy/security approval, including consent and sender identity. A BAA does not make ordinary SMS encrypted.

## 2. Google Cloud Run setup (pilot)

Existing service: edgeclinical-ehr-preview, us-central1. Use the existing project and service account. Keep Twilio and all other settings intact. Create Secret Manager secrets and grant the Cloud Run service identity access only to these secrets. Reference fixed secret versions as container environment variables. Do not log their values.

Set these variables for ONE active clinic:
- SIGNALWIRE_CLINIC_ID: exact EHR clinic ID, not display name.
- SIGNALWIRE_SPACE: hostname only, e.g. your-space.signalwire.com (no scheme/path).
- SIGNALWIRE_PROJECT_ID: project UUID.
- SIGNALWIRE_FROM: approved sender, +1 plus ten digits.
- SIGNALWIRE_TEST_TO: your own designated non-patient staff phone, +1 plus ten digits.
- SIGNALWIRE_API_TOKEN: secret reference.
- SIGNALWIRE_SIGNING_KEY: secret reference (not the API token).
- SIGNALWIRE_MODE: pilot
- SIGNALWIRE_LIVE_APPROVED: false

In pilot mode only admin/subadmin's explicit Send test text for this clinic uses SignalWire, to the one designated staff number, with fixed non-patient text. Existing patient texts use the existing Twilio route if configured. Other clinics are unchanged. The connection check indicates configured settings, not actual network delivery.

Deploy a tagged revision without live traffic; check health and settings first. Use a segregated fictional appointment and test device; the callback canonical URL is only on the main domain, so test the signed webhook after the approved code revision serves that domain. In SignalWire configure inbound messaging for the dedicated number using Compatibility/cXML HTTP POST to exactly https://edgeclinicalehr.com/api/sms/signalwire/inbound (no trailing slash, query or alternate host). The endpoint verifies the signing key, account and destination number before persisting a suppression. Never point a real patient texting number at a test deployment.

In Settings → Text messaging, choose the clinic, Check connection, then Send test text. Verify delivery independently on your phone. A queued/accepted response is not proof of delivery. Verify STOP using a second fictional/staff number or after all delivery tests: the clinic's Recent texts should show opt-out; subsequent sends to that number are refused. Replays cannot unsuppress a recipient. Test invalid signature, cross-clinic scope and wrong destination rejection. Check the SignalWire dashboard for delivery and callback failures.

## 3. Production activation – HOLD pending operational acceptance

Only after the clinic's approval of the BAA/security setup and confirmed campaign, actual phone delivery, signed STOP callback, suppression, and monitoring process: a cloud administrator can explicitly set SIGNALWIRE_MODE=live AND SIGNALWIRE_LIVE_APPROVED=true. In this mode the designated clinic routes real messages to SignalWire; no fallback to Twilio on failure. Other clinics retain Twilio. Keep the approval flag false if any acceptance fails.

SignalWire requires the application to honor inbound opt-outs; https://signalwire.com/docs/platform/messaging/send-and-receive-messages. The original pilot handled replies as metadata only. The production extension described below provides a restricted inbox and reviewed consent workflow. STOP and other non-HELP replies suspend further texting for that clinic/recipient, persist a server-only suppression and create a masked log entry. HELP/INFO is logged for staff follow-up. Actual message bodies, raw numbers and media are not copied to EHR logs. Carrier STOP acknowledgement behavior must be verified during the pilot. Arrange a staffed monitoring/help process with SignalWire, including timely follow-up of ambiguous requests through an approved alternative channel. No START/UNSTOP or edited chart preference automatically clears a suppression; use the documented review workflow below. Do not delete suppressions to bypass consent. The extension below supports restricted two-way administrative messaging; not clinical SMS chat.

For rollback set SIGNALWIRE_MODE=pilot, SIGNALWIRE_LIVE_APPROVED=false; keep the callback and suppression records so previous opt-outs persist. Verify the correct sender and consent before switching carriers; no automatic retry/failover is implemented. Do not run duplicate reminder jobs or use real patient data for acceptance tests.

## 4. Production workflow (PR 71 extension)

The extended release implements clinic administrator/subadministrator access to a dedicated reply inbox, carrier delivery updates, safe administrative text templates, and reviewed per-message re-consent. It continues to use the existing appointment, registration, secure questionnaire/form and telehealth flows. Messages are ordinary SMS; clinical conversations stay in the secure EHR/portal.

Additional environment settings:
- SIGNALWIRE_BRAND: approved non-treatment-specific sender name (2–40 characters).
- SIGNALWIRE_HELP_PHONE: clinic's public support phone in +1 format.
- SIGNALWIRE_REPLY_BODY_APPROVED: false by default. Set true only after the clinic separately approves retaining inbound SMS contents (patients may send PHI even when asked not to) under the applicable BAA, access, retention and monitoring policy. The production inbox then displays new reply text to administrators/subadministrators only. Existing metadata-only events do not gain contents. Disabling the flag stops retention and hides existing bodies, not deletes them.
- Both live flags remain mandatory; a valid brand and help number are also required for live sending.

For deployment, after merging and deploying the exact tested code as a tagged no-traffic revision, the included `scripts/setup-signalwire.sh` can create Secret Manager version-pinned references and a separate **pilot** configuration revision (also no traffic). Run it only when the desired source revision is the latest ready revision, with the verified project/service selected. It does not purchase a number, alter Twilio, schedule another job, change IAM broadly, or switch traffic. Review both revisions and route explicitly only after test/approval. See the Google Cloud CLI docs for service updates and traffic: https://cloud.google.com/sdk/gcloud/reference/run/services/update and https://cloud.google.com/sdk/gcloud/reference/run/services/update-traffic.

Send a staff test message and verify the physical handset, then verify its status in Settings → Text messaging → Reply inbox & delivery. Outbound messages set the signed provider callback URL `https://edgeclinicalehr.com/api/sms/signalwire/delivery` automatically. Callback signatures are checked against the exact URL, project and sender; callback body and recipient number are discarded. Duplicate status reports are ignored and late nonterminal reports do not regress final delivery status. Carrier status is advisory; verify the provider log when callbacks are missing or conflict. The public domain must point to the tested code for both callbacks.

For HELP/INFO, the signed callback responds with the approved brand and public support phone, never with patient information; carrier STOP/UNSTOP confirmations are not duplicated. Confirm actual STOP/HELP/UNSTOP behavior on your test device, including provider-level blocking. Every other incoming reply pauses further texts to that number. The inbox distinguishes opt-out, help, re-consent request and other replies, masks the number, never downloads MMS, and shows possible current matching charts (shared numbers are not assumed to belong to one patient). Marking reviewed does not unpause. To resolve a hold, administrators must verify the unique current chart phone and re-consent outside SMS, chart consent, and carrier opt-in/unblock independently where applicable, then document the verification. Resolve each hold; new/other events remain held, and a retry of a reviewed callback cannot reopen or clear a different event. Legacy pilot suppressions, if any, remain held; contact the administrator for a reviewed migration rather than deleting records. No automatic START/UNSTOP override.

The inbox also offers approved administrative text choices: call office, complete previously sent forms, or confirm SMS enrollment. The clinic name and support phone come from secure server configuration; no arbitrary message content, no ad campaigns, and no clinical data. Existing secure form/questionnaire and video links continue through the same patient consent checks. All sends require patient consent, chart phone, active clinic, and no outstanding suppression. Manual sends use one-time request IDs; live automated reminders claim each appointment once to avoid duplicate scheduled sends across instances. A failed or uncertain claimed send must be investigated in the provider log before manually sending again; no automatic retry/fallback. Staff should arrange a reliable callback/monitoring schedule; the inbox is not an emergency service.

The existing `edgeclinical-sms-reminders` job, if already configured, works with both providers. Check its target and successful execution in Cloud Scheduler; if absent, configure exactly one authenticated hourly job to call the existing /api/sms/reminders/run endpoint using the existing PACKET_CRON_KEY secret and X-Cron-Key header. Do not expose the secret in command logs or duplicate the job. See scripts/setup-sms.sh for the existing Twilio-specific scheduler pattern, but do NOT run that script merely to configure SignalWire because it changes Twilio settings.

Operational hold: no real patient traffic until the approved sending campaign, applicable BAA/security review, accurate documented opt-in/opt-out disclosures, supported help workflow, patient-consent and fictional chart tests, carrier delivery, signed inbound/status webhooks, and reminder job have been verified. Use the clinic's approved brand and consent language; confirm current carrier registration requirements with SignalWire. Keep SIGNALWIRE_LIVE_APPROVED=false until these steps are complete. For deployment rollback, route explicitly to the previous healthy revision and pause SignalWire sends at the provider if necessary; preserve suppression records and callback endpoint coverage before resuming any messaging. An older revision without these new suppression checks must not send patient texts after new opt-outs have been recorded.
