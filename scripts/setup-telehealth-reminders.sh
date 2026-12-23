#!/usr/bin/env bash
# Run only after deploying the reviewed code and verifying clinic messaging approval.
# Installs a separate 15-minute job; leaves the packet and routine SMS jobs unchanged.
set -euo pipefail
: "${PROJECT:?Set the Google Cloud project}"
: "${REGION:?Set the Cloud Run region}"
: "${SERVICE:?Set the deployed Cloud Run service name}"
: "${CLINIC_IDS:?Set comma-separated approved clinic IDs}"
: "${CHANNELS:?Set email,text or email (only approved channels)}"
[[ "$CHANNELS" == "email,text" || "$CHANNELS" == "email" || "$CHANNELS" == "text" ]]
SECRET="${CRON_SECRET:-PacketCronKey}"
JOB=edgeclinical-telehealth-join-reminders
KEY=$(gcloud secrets versions access latest --secret="$SECRET" --project="$PROJECT")
URL=$(gcloud run services describe "$SERVICE" --region="$REGION" --project="$PROJECT" --format='value(status.url)')
[[ "$URL" == https://* ]]
# Cloud Run must already have PACKET_CRON_KEY from the existing scheduler setup.
gcloud run services update "$SERVICE" --region="$REGION" --project="$PROJECT" \
 --update-env-vars "^;^EDGE_TELEHEALTH_REMINDER_CLINICS=$CLINIC_IDS;EDGE_TELEHEALTH_REMINDER_CHANNELS=$CHANNELS" --quiet
gcloud services enable cloudscheduler.googleapis.com --project="$PROJECT" --quiet
if gcloud scheduler jobs describe "$JOB" --location="$REGION" --project="$PROJECT" >/dev/null 2>&1; then
 gcloud scheduler jobs update http "$JOB" --location="$REGION" --project="$PROJECT" --schedule="*/15 * * * *" --time-zone="Etc/UTC" --uri="$URL/api/telehealth/reminders/run" --http-method=POST --update-headers="X-Cron-Key=$KEY" --attempt-deadline=300s --quiet
else
 gcloud scheduler jobs create http "$JOB" --location="$REGION" --project="$PROJECT" --schedule="*/15 * * * *" --time-zone="Etc/UTC" --uri="$URL/api/telehealth/reminders/run" --http-method=POST --headers="X-Cron-Key=$KEY" --attempt-deadline=300s --quiet
fi
echo "Scheduled. Review job and delivery status; no immediate test send was triggered."
