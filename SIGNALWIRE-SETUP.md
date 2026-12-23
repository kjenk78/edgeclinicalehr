# SignalWire – clinic-scoped SMS pilot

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

SignalWire requires the application to honor inbound opt-outs; https://signalwire.com/docs/platform/messaging/send-and-receive-messages. This initial release accepts inbound replies only for conservative suppression and review, not a conversational inbox. STOP and other non-HELP replies suspend further texting for that clinic/recipient, persist a server-only suppression and create a masked log entry. HELP/INFO is logged for staff follow-up. Actual message bodies, raw numbers and media are not copied to EHR logs. Carrier STOP acknowledgement behavior must be verified during the pilot. Arrange a staffed monitoring/help process with SignalWire, including timely follow-up of ambiguous requests through an approved alternative channel. No START/UNSTOP or edited chart preference automatically clears a suppression; a future documented re-consent workflow must be reviewed before routine production operation. Do not delete suppressions to bypass consent. This is not yet a full two-way texting feature.

For rollback set SIGNALWIRE_MODE=pilot, SIGNALWIRE_LIVE_APPROVED=false; keep the callback and suppression records so previous opt-outs persist. Verify the correct sender and consent before switching carriers; no automatic retry/failover is implemented. Do not run duplicate reminder jobs or use real patient data for acceptance tests.
