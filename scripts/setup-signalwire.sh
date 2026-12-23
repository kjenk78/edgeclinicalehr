#!/usr/bin/env bash
# Run in YOUR Google Cloud Shell after deploying PR 71 code. Never send secrets
# in chat, GitHub, screenshots, shell arguments or local files. Creates a
# no-traffic pilot revision, not live patient delivery.
set +x
set -euo pipefail
PROJECT=project-69efb839-3564-4954-bd5
REGION=us-central1
SERVICE=edgeclinical-ehr-preview

gcloud run services describe "$SERVICE" --project "$PROJECT" --region "$REGION" \
  --format='yaml(status.latestReadyRevisionName,status.traffic)'
echo "Verify the latest ready revision contains the tested SignalWire code. Existing traffic will not be changed."
read -r -p "Type PILOT to continue: " confirmed
[[ "$confirmed" == PILOT ]] || exit 1
read -r -p "Clinic setup ID (from EHR Text messaging settings): " CLINIC
read -r -p "SignalWire Space hostname (name.signalwire.com): " SPACE
read -r -p "Project UUID: " SWPROJECT
read -r -p "Approved SMS sender number (+1...): " FROM
read -r -p "Designated non-patient staff test phone (+1...): " TEST_TO
read -r -p "Approved neutral sender brand: " BRAND
read -r -p "Public clinic support phone (+1...): " HELP
[[ "$CLINIC" =~ ^[A-Za-z0-9_-]{1,100}$ && "$SPACE" =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.signalwire\.com$ && "$SWPROJECT" =~ ^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$ ]] || { echo "Invalid clinic, Space or project."; exit 1; }
for phone in "$FROM" "$TEST_TO" "$HELP"; do
  [[ "$phone" =~ ^\+1[2-9][0-9]{9}$ ]] || { echo "Invalid US phone number."; exit 1; }
done
brand_re="^[a-zA-Z0-9][a-zA-Z0-9 .&'-]{1,39}$"
[[ "$BRAND" =~ $brand_re ]] || { echo "Invalid brand."; exit 1; }
read -r -s -p "SignalWire messaging API token (hidden): " TOKEN; echo
read -r -s -p "SignalWire webhook signing key (hidden): " SIGNING; echo
[[ -n "$TOKEN" && -n "$SIGNING" ]] || { echo "Both credentials required."; exit 1; }
trap 'unset TOKEN SIGNING' EXIT
SA=$(gcloud run services describe "$SERVICE" --project "$PROJECT" --region "$REGION" --format='value(spec.template.spec.serviceAccountName)')
[[ -n "$SA" ]] || { echo "Cannot determine existing service identity. Stop and check service configuration."; exit 1; }
put_secret(){
  local key="$1" value="$2" version
  if ! gcloud secrets describe "$key" --project "$PROJECT" >/dev/null 2>&1; then
    gcloud secrets create "$key" --project "$PROJECT" --replication-policy=automatic --quiet >/dev/null
  fi
  version=$(printf %s "$value" | gcloud secrets versions add "$key" --project "$PROJECT" --data-file=- --format='value(name)')
  version="${version##*/}"
  [[ "$version" =~ ^[0-9]+$ ]] || { echo "Unable to verify secret version" >&2; return 1; }
  gcloud secrets add-iam-policy-binding "$key" --project "$PROJECT" --member="serviceAccount:$SA" --role=roles/secretmanager.secretAccessor --quiet >/dev/null
  printf %s "$version"
}
TOKEN_VERSION=$(put_secret EdgeSignalWireApiToken "$TOKEN")
KEY_VERSION=$(put_secret EdgeSignalWireSigningKey "$SIGNING")
unset TOKEN SIGNING

gcloud run services update "$SERVICE" --project "$PROJECT" --region "$REGION" \
  --update-secrets "SIGNALWIRE_API_TOKEN=EdgeSignalWireApiToken:$TOKEN_VERSION,SIGNALWIRE_SIGNING_KEY=EdgeSignalWireSigningKey:$KEY_VERSION" \
  --update-env-vars "SIGNALWIRE_CLINIC_ID=$CLINIC,SIGNALWIRE_SPACE=$SPACE,SIGNALWIRE_PROJECT_ID=$SWPROJECT,SIGNALWIRE_FROM=$FROM,SIGNALWIRE_TEST_TO=$TEST_TO,SIGNALWIRE_BRAND=$BRAND,SIGNALWIRE_HELP_PHONE=$HELP,SIGNALWIRE_MODE=pilot,SIGNALWIRE_LIVE_APPROVED=false,SIGNALWIRE_REPLY_BODY_APPROVED=false" \
  --no-traffic --tag=signalwire-pilot
gcloud run services describe "$SERVICE" --project "$PROJECT" --region "$REGION" --format='yaml(status.latestReadyRevisionName,status.traffic)'
echo "Pilot revision created; no patient traffic activated. Verify the code, route only after review, then test the staff phone and callbacks."
