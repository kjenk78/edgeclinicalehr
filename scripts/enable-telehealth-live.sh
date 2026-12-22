#!/usr/bin/env bash
# Turn on video visits in the LIVE EHR for one clinic (all of its patients), using the
# self-hosted video server. Copies the video server's key and secret from the staging
# project's Secret Manager into the live project's Secret Manager (never printed), lets
# the live EHR read only those two secrets, and sets the video settings on the service.
#   bash scripts/enable-telehealth-live.sh CLINIC_ID          # e.g. cd932f108
#   bash scripts/enable-telehealth-live.sh off                # switch video off again
set -euo pipefail
P=project-69efb839-3564-4954-bd5; R=us-central1; S=edgeclinical-ehr-preview; STG=edgeclinical-staging
VIDEO_URL="wss://video.edgeclinicalehr.com"
CLINIC="${1:-}"; [ -n "$CLINIC" ] || { echo "Give the clinic id (or 'off')."; exit 1; }
if [ "$CLINIC" = off ]; then
  gcloud run services update "$S" --project "$P" --region "$R" --quiet --update-env-vars EDGE_TELEHEALTH_PILOT=false 2>&1 | tail -2
  echo "DONE: video visits are OFF in the live EHR."; exit 0
fi
[[ "$CLINIC" =~ ^[A-Za-z0-9_-]{1,120}$ ]] || { echo "Clinic id looks wrong. Nothing changed."; exit 1; }
SA=$(gcloud run services describe "$S" --project "$P" --region "$R" --format='value(spec.template.spec.serviceAccountName)')
[ -n "$SA" ] || SA="$(gcloud projects describe "$P" --format='value(projectNumber)')-compute@developer.gserviceaccount.com"
echo "== Live EHR runs as: $SA"
gcloud services enable secretmanager.googleapis.com --project "$P" >/dev/null
for s in edge-livekit-key edge-livekit-secret; do
  if ! gcloud secrets describe "$s" --project "$P" >/dev/null 2>&1; then
    gcloud secrets create "$s" --project "$P" --replication-policy=automatic --format=none
  fi
  # Copy the current value from staging only if live has no version yet or it differs.
  NEW=$(gcloud secrets versions access latest --secret "$s" --project "$STG" | sha256sum | cut -c1-16)
  OLD=$(gcloud secrets versions access latest --secret "$s" --project "$P" 2>/dev/null | sha256sum | cut -c1-16 || true)
  if [ "$NEW" != "$OLD" ]; then
    gcloud secrets versions access latest --secret "$s" --project "$STG" | gcloud secrets versions add "$s" --project "$P" --data-file=- --format=none
    echo "  $s: copied to live"
  else echo "  $s: already current"; fi
  gcloud secrets add-iam-policy-binding "$s" --project "$P" --member "serviceAccount:$SA" --role roles/secretmanager.secretAccessor --format=none
done
echo "== Updating the live EHR (clinic $CLINIC, all of its patients)"
gcloud run services update "$S" --project "$P" --region "$R" --quiet \
  --update-env-vars "EDGE_TELEHEALTH_PILOT=true,EDGE_LIVEKIT_URL=$VIDEO_URL,EDGE_TELEHEALTH_TEST_CLINICS=$CLINIC,EDGE_TELEHEALTH_TEST_PATIENTS=*" \
  --update-secrets "EDGE_LIVEKIT_KEY=edge-livekit-key:latest,EDGE_LIVEKIT_SECRET=edge-livekit-secret:latest" 2>&1 | tail -3
echo "DONE: video visits are ON in the live EHR for clinic $CLINIC."
