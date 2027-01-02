# EdgeClinical Telnyx SMS
One dedicated US number and messaging profile per configured clinic in this release. Leave TELNYX_CLINIC_ID unset for existing routing. Do not reuse a number for multiple clinics. Staff sign-in and fax are separate.

## Staff-only trial alongside an active provider

For a clinic already using SignalWire, leave TELNYX_CLINIC_ID unset. Set TELNYX_STAFF_CLINIC_ID to its setup ID instead, with TELNYX_MODE=pilot, TELNYX_LIVE_APPROVED=false and the same key, profile, sender, public key and staff destination as below. Never set both clinic selectors. Only the administrator test action uses Telnyx. Normal messages retain the primary provider. The staff recipient must be dedicated to testing. Replies from that phone share clinic suppression rules, including holds on the primary route. Other inbound numbers are rejected. Use a dedicated, unpublished test sender. Remove the staff selector to end the trial.

## One EdgeClinical EHR number (staff codes and patient texts)

Set TELNYX_BRAND to exactly `EdgeClinical EHR` to match the registered brand. In live mode:

- Patient texts start "EdgeClinical EHR for <clinic>:". They go only to patients whose chart says they agreed to texts from EdgeClinical EHR (`smsConsentFrom`). Online registration, online booking, the MedWoRx consent form (v1.5) and the patient details form record it. Permission given only to the clinic does not count.
- TELNYX_STAFF_CODES=true sends sign-in and password reset codes for every clinic from this number. Leave it unset until the campaign covers them. To go back, remove it.

Password reset codes go only to people who set up texted codes after the consent box named password reset. They get the emailed link, then a texted code (or a recovery code). Everyone else keeps the emailed link alone. Anyone can still ask Identity Platform directly for its standard reset email; two-step sign-in still protects the account after such a reset.

## Exclusive routing for isolated clinics

1. Deploy the branch to staging first. Configure Standard webhooks for the staging origin plus /api/sms/telnyx/webhook. After production deployment use https://edgeclinicalehr.com/api/sms/telnyx/webhook (POST JSON, inbound and delivery). No failover or MM7. Enable US destinations only. Assign the verified sender to the profile. Configure carrier STOP, START and HELP responses. START requires manual EHR consent review. Replies are not automatic appointment confirmations.
2. On the serving Cloud Run revision bind TELNYX_API_KEY through Secret Manager. Set TELNYX_PUBLIC_KEY to the account's base64 Ed25519 public key, TELNYX_MESSAGING_PROFILE_ID to the profile UUID, TELNYX_FROM and TELNYX_TEST_TO to different +1 E.164 numbers, TELNYX_MODE=pilot and TELNYX_CLINIC_ID to the exact clinic setup ID from Text messaging. Use an isolated test clinic. Selecting a clinic replaces its current SMS route and blocks patient sending in pilot, including automated reminders. No fallback. Keep any existing live sender on its current clinic until cutover.
3. In Text messaging send a staff test. Verify handset receipt and final delivery. Reply STOP twice and verify holds, then START and verify review is still required. Ensure ordinary replies appear without content. Test repeat delivery and wrong signature. If using a scheduler or additional service, apply the same settings to all senders before enabling. Do not split traffic between providers.
4. Before patient use confirm a signed BAA covering the service, US traffic, registered sender, clinic consent, minimal content and authorized operations. Set TELNYX_BRAND, TELNYX_HELP_PHONE, TELNYX_MODE=live and TELNYX_LIVE_APPROVED=true only after review. Leave TELNYX_REPLY_BODY_APPROVED unset unless separately authorized. Do not log payloads or tokens. Monitor failed callbacks and reconcile opt-outs before any provider switch. To pause sending keep the clinic selected in pilot. Removing the clinic ID restores legacy routing and stops Telnyx callbacks, so drain outstanding traffic before removing it.

Local test: node --test tests/telnyx.test.mjs
