#!/usr/bin/env bash
# Sets up the daily new-patient form reminder run with Cloud Scheduler.
# Safe to run again: it reuses the secret and updates the job.
set -euo pipefail
PROJECT=project-69efb839-3564-4954-bd5
REGION=us-central1
SERVICE=edgeclinical-ehr-preview
SECRET=PacketCronKey
JOB=edgeclinical-packet-reminders
URL=https://edgeclinical-ehr-preview-300556537572.us-central1.run.app/api/packet/reminders/run

gcloud config set project "$PROJECT" >/dev/null
echo "1/5 Enabling Cloud Scheduler"
gcloud services enable cloudscheduler.googleapis.com --quiet

echo "2/5 Creating the reminder key in Secret Manager"
if gcloud secrets describe "$SECRET" >/dev/null 2>&1; then
  KEY=$(gcloud secrets versions access latest --secret="$SECRET")
else
  KEY=$(openssl rand -hex 24)
  printf %s "$KEY" | gcloud secrets create "$SECRET" --replication-policy=automatic --data-file=- --quiet
fi

echo "3/5 Letting the EHR service read the key"
SA=$(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(spec.template.spec.serviceAccountName)')
if [ -z "$SA" ]; then SA="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')-compute@developer.gserviceaccount.com"; fi
gcloud secrets add-iam-policy-binding "$SECRET" --member="serviceAccount:$SA" --role=roles/secretmanager.secretAccessor --quiet >/dev/null

echo "4/5 Giving the key to the EHR service"
gcloud run services update "$SERVICE" --region "$REGION" --update-secrets "PACKET_CRON_KEY=$SECRET:latest" --quiet 2>&1 | tail -1

echo "5/5 Scheduling the daily reminder run (8:17 AM Central)"
if gcloud scheduler jobs describe "$JOB" --location "$REGION" >/dev/null 2>&1; then
  gcloud scheduler jobs update http "$JOB" --location "$REGION" --schedule "17 8 * * *" --time-zone "America/Chicago" --uri "$URL" --http-method POST --update-headers "X-Cron-Key=$KEY" --quiet >/dev/null
else
  gcloud scheduler jobs create http "$JOB" --location "$REGION" --schedule "17 8 * * *" --time-zone "America/Chicago" --uri "$URL" --http-method POST --headers "X-Cron-Key=$KEY" --attempt-deadline 300s --quiet >/dev/null
fi
echo "Testing the job now"
gcloud scheduler jobs run "$JOB" --location "$REGION" --quiet
echo "DONE: daily reminders are scheduled."
