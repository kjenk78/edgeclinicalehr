#!/usr/bin/env bash
# Connects Twilio text messaging to the EHR and schedules hourly reminder texts.
# Run it yourself in Cloud Shell. It asks for your Twilio values; what you type
# goes straight into Secret Manager and is never shown or written to a file.
# Safe to run again (to change the number or rotate the token).
set -euo pipefail
PROJECT=project-69efb839-3564-4954-bd5
REGION=us-central1
SERVICE=edgeclinical-ehr-preview
JOB=edgeclinical-sms-reminders
URL=https://edgeclinical-ehr-preview-300556537572.us-central1.run.app/api/sms/reminders/run

gcloud config set project "$PROJECT" >/dev/null
echo "Twilio Console > Account info has the Account SID and Auth Token."
read -r -p "Twilio Account SID (starts with AC): " SID
[[ "$SID" =~ ^AC[0-9a-fA-F]{32}$ ]] || { echo "That doesn't look like an Account SID."; exit 1; }
read -r -s -p "Twilio Auth Token (hidden as you type): " TOKEN; echo
[ ${#TOKEN} -ge 32 ] || { echo "That doesn't look like an Auth Token."; exit 1; }
read -r -p "Messaging Service SID (starts with MG), or leave blank to use a phone number: " MSID
FROM=""
if [ -z "$MSID" ]; then
  read -r -p "Twilio phone number in +1XXXXXXXXXX format: " FROM
  [[ "$FROM" =~ ^\+1[0-9]{10}$ ]] || { echo "Enter the number like +15125550123."; exit 1; }
else
  [[ "$MSID" =~ ^MG[0-9a-fA-F]{32}$ ]] || { echo "That doesn't look like a Messaging Service SID."; exit 1; }
fi

put_secret() { # name value
  if gcloud secrets describe "$1" >/dev/null 2>&1; then printf %s "$2" | gcloud secrets versions add "$1" --data-file=- --quiet >/dev/null
  else printf %s "$2" | gcloud secrets create "$1" --replication-policy=automatic --data-file=- --quiet >/dev/null; fi
}
echo "1/5 Enabling services"
gcloud services enable secretmanager.googleapis.com cloudscheduler.googleapis.com --quiet
echo "2/5 Saving the Twilio values in Secret Manager"
put_secret TwilioAccountSid "$SID"
put_secret TwilioAuthToken "$TOKEN"
if [ -n "$MSID" ]; then put_secret TwilioSender "$MSID"; else put_secret TwilioSender "$FROM"; fi
if ! gcloud secrets describe PacketCronKey >/dev/null 2>&1; then printf %s "$(openssl rand -hex 24)" | gcloud secrets create PacketCronKey --replication-policy=automatic --data-file=- --quiet >/dev/null; fi
KEY=$(gcloud secrets versions access latest --secret=PacketCronKey)
unset TOKEN

echo "3/5 Letting the EHR service read them"
SA=$(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(spec.template.spec.serviceAccountName)')
if [ -z "$SA" ]; then SA="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')-compute@developer.gserviceaccount.com"; fi
for S in TwilioAccountSid TwilioAuthToken TwilioSender PacketCronKey; do
  gcloud secrets add-iam-policy-binding "$S" --member="serviceAccount:$SA" --role=roles/secretmanager.secretAccessor --quiet >/dev/null
done

echo "4/5 Giving them to the EHR service"
if [ -n "$MSID" ]; then SENDER_VAR=TWILIO_MESSAGING_SERVICE_SID; OTHER=TWILIO_FROM; else SENDER_VAR=TWILIO_FROM; OTHER=TWILIO_MESSAGING_SERVICE_SID; fi
gcloud run services update "$SERVICE" --region "$REGION" --remove-secrets "$OTHER" --quiet >/dev/null 2>&1 || true
gcloud run services update "$SERVICE" --region "$REGION" \
  --update-secrets "TWILIO_ACCOUNT_SID=TwilioAccountSid:latest,TWILIO_AUTH_TOKEN=TwilioAuthToken:latest,$SENDER_VAR=TwilioSender:latest,PACKET_CRON_KEY=PacketCronKey:latest" \
  --update-env-vars "CLINIC_TZ=America/Chicago" --quiet 2>&1 | tail -1

echo "5/5 Scheduling reminder texts every hour (they only go out 8 AM to 8 PM Central)"
if gcloud scheduler jobs describe "$JOB" --location "$REGION" >/dev/null 2>&1; then
  gcloud scheduler jobs update http "$JOB" --location "$REGION" --schedule "7 * * * *" --time-zone "America/Chicago" --uri "$URL" --http-method POST --update-headers "X-Cron-Key=$KEY" --quiet >/dev/null
else
  gcloud scheduler jobs create http "$JOB" --location "$REGION" --schedule "7 * * * *" --time-zone "America/Chicago" --uri "$URL" --http-method POST --headers "X-Cron-Key=$KEY" --attempt-deadline 300s --quiet >/dev/null
fi
echo "DONE: Twilio is connected. In the EHR, open Settings > Clinic & team settings > Text messaging, click Check connection, then Send test text."
