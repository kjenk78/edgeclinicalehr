# SMS Gateway for Android — EdgeClinical EHR

This is an opt-in, private-gateway integration for generic appointment reminders
and incomplete-form reminders. It does not send diagnoses, patient names,
medications, URLs containing patient identifiers, or free-text clinical advice.
SMS replies can contain sensitive information; staff must monitor them and
route clinical issues to the secure chart/portal. Standard SMS is not encrypted
end-to-end and may be visible on a shared phone or on its lock screen.

## EHR use

1. Open **Reminders**, **Schedule**, **Work inbox**, or a patient's chart and select
   **Open SMS workspace**. The server uses the signed-in user, assigned clinic,
   and current clinic access status; billing and patient accounts cannot access
   the SMS workspace. A clinic administrator or organization administrator can
   change the clinic's SMS settings.
2. **Disabled** is the default. **Test / simulation** records synthetic delivery
   states without contacting the gateway. **Live SMS** requires provisioned
   private connection credentials, a cron secret, and a clinic approval check.
3. Select a patient using their name, DOB, or ID. Verify the mobile number and
   record explicit opt-in; consent is bound to that exact number. A changed
   number requires fresh consent. Shared numbers are not sent reminders.
4. Select an upcoming appointment and send an appointment reminder or an
   incomplete-forms reminder (where there is an available completion route).
   Choose automatic 24-hour / 2-hour appointment notifications, or a single
   forms reminder 2–3 days in advance during local daytime.
5. The inbox displays the latest 100 clinic SMS log entries, including incoming
   replies, simulated entries, accepted submissions and signed delivery events.
   An ambiguous/unknown sender is not automatically attached to a chart.
   STOP and common opt-out commands suppress later reminders for the number.
   Staff must explicitly record new consent if the patient later opts back in.

## Private gateway provisioning (deployment operator)

Use a dedicated clinic-managed Android phone, active SIM, supported carrier
plan and a clinic-controlled SMS Gateway for Android private server. Follow
the upstream [private-server instructions](https://docs.sms-gate.app/).
The phone is the sender; recipients may have any ordinary SMS-capable phone.
Do NOT expose the local Android HTTP server directly to the public internet;
the EHR connects to a privately operated HTTPS gateway API.
A different device/account should be used for each clinic. The shared public
SMS Gateway cloud relay is intentionally not an accepted patient-data endpoint.
Confirm protection of SMS data at rest on the phone and server, carrier terms,
required agreements (including BAAs where applicable), retention, secure
backups, incident response, and consent before deployment.

Configure **Cloud Run Secret Manager**, not GitHub or the browser, with
`SMS_GATEWAYS_JSON` (one JSON object, keyed by actual EdgeClinical clinic ID).
Example with entirely fictitious values:

```json
{
  "clinic-id-from-ehr": {
    "url": "https://private-gateway.example.invalid/3rdparty/v1",
    "username": "private-account",
    "password": "secret-from-gateway",
    "deviceId": "device-id-from-gateway",
    "webhookSecret": "device-webhook-signing-key"
  }
}
```

A separate secret `SMS_CRON_KEY` protects the reminder sweep. Provision these
through Secret Manager with the EHR runtime service account authorized to read
them. Do not communicate credentials in chat or commit them. A valid private
HTTPS endpoint is required, redirects are refused, and the gateway request uses
Basic authentication with the specified device. If the same device ID is
assigned to another clinic, the connection is rejected. Verify credentials
and the device in the EHR using **Verify device** (no SMS is sent).

Configure the dedicated Android device's webhook signing key to match the secret.
Register four delivery status callbacks and the incoming SMS callback using
the [upstream webhook API](https://docs.sms-gate.app/features/webhooks/).
Each registration is device-specific:

- `sms:received`
- `sms:sent`
- `sms:delivered`
- `sms:failed`
- `sms:cancelled`

Destination: `https://edgeclinicalehr.com/api/sms/webhook/<clinic-id>`
(or the actual environment's EHR base URL). Use the private server's
`POST /3rdparty/v1/webhooks` with fields `url`, `event`, and `device_id`.
Verify every callback: the EHR checks the exact raw-body HMAC, timestamp
(within five minutes), assigned device, clinic, and event ID. Turn on carrier
delivery reports if supported. Test with fictional consenting test records
and a clinic-controlled recipient before using real patients.

## Automatic scheduling

Configure a Cloud Scheduler HTTPS POST every 15 minutes to
`/api/sms/sweep`, sending the secret as the `X-Cron-Key` header.
Restrict scheduler job access; do not expose the secret in logs or shell history.
This is independent from the existing daily packet email job.
Keep the SMS modes disabled until validation. A successful gateway response
means **accepted**, not delivered to the patient. Delivery reports are not
guaranteed by every carrier or handset. Interrupted/ambiguous gateway calls
are marked **Needs review** rather than resent. Inspect the SMS device before
manually resending. SMS can be delayed or lost; medication advice, clinical
emergencies, and time-critical communication must use other channels.

## Validation and operational limits

Run `node --test tests/sms.test.mjs` (Node 24).
Tests use an in-memory database and mocked gateway, not patient data.
Automatic send reservations use Firestore create-with-exists-false preconditions,
plus stable gateway message IDs. Clinic/time-slot/timezone and consent checks
run immediately before submission. Status webhooks and incoming replies are
separate from the portal's clinical messaging.

Before live production approval: test on a nonproduction Cloud Run revision
with the actual private gateway and phone (including Android/iPhone delivery,
STOP, failures, local time, and outage behavior), verify Firestore access and
atomic reservations, conduct security and privacy review, set up monitoring,
and extend the EHR backup/record-release/export workflow to include the separate
SMS collections as appropriate. Current SMS logs are not included in the
browser chart export; inbound replies are not automatically filed into a signed
clinical note. The integration provides template-based outbound messaging;
arbitrary two-way free-text sending is intentionally not enabled.

Upstream API reference: https://docs.sms-gate.app/integration/api/
