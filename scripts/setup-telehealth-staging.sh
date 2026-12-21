#!/usr/bin/env bash
# EdgeClinical telehealth pilot: a separate TEST copy of the EHR in the staging
# project, wired to the self-hosted video server. Fictional data only.
# Never touches the live EHR project. Safe to re-run.
#
#   bash scripts/setup-telehealth-staging.sh                      # first deploy (video allowlists empty)
#   bash scripts/setup-telehealth-staging.sh CLINIC_ID PATIENT_ID  # turn video on for one test clinic + test patient
set -euo pipefail

LIVE_PROJECT="project-69efb839-3564-4954-bd5"; LIVE_SERVICE="edgeclinical-ehr-preview"
REGION="us-central1"; SERVICE="edgeclinical-ehr-staging"; SA_NAME="edge-ehr-staging"
VIDEO_URL="wss://video.edgeclinicalehr.com"
SDK_VERSION="2.25.0"
CLINICS="${1:-none}"; PATIENTS="${2:-none}"
say(){ printf '\n== %s\n' "$*"; }

say "Finding the staging project"
P=""
for p in $(gcloud projects list --format='value(projectId)'); do
  [ "$p" = "$LIVE_PROJECT" ] && continue
  if gcloud iam workload-identity-pools describe edge-github-staging --location=global --project="$p" >/dev/null 2>&1; then P="$p"; break; fi
done
[ -n "$P" ] && [ "$P" != "$LIVE_PROJECT" ] || { echo "Staging project not found. Nothing changed."; exit 1; }
PN=$(gcloud projects describe "$P" --format='value(projectNumber)')
HOST="$SERVICE-$PN.$REGION.run.app"
SA="$SA_NAME@$P.iam.gserviceaccount.com"
echo "Staging project: $P   test EHR: https://$HOST"

# Same owner sign-in email as the live EHR (read from its settings, not stored in this repo).
OWNER_EMAIL="${OWNER_EMAIL:-$(gcloud run services describe "$LIVE_SERVICE" --project "$LIVE_PROJECT" --region "$REGION" --format=json \
  | python3 -c 'import sys,json;e=json.load(sys.stdin)["spec"]["template"]["spec"]["containers"][0].get("env",[]);print(next((x.get("value","") for x in e if x["name"]=="OWNER_EMAIL"),""))')}"
[ -n "$OWNER_EMAIL" ] || { echo "Set OWNER_EMAIL and re-run."; exit 1; }

say "APIs"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
  identitytoolkit.googleapis.com firestore.googleapis.com apikeys.googleapis.com --project "$P"

say "Firestore (test data only)"
gcloud firestore databases describe --database='(default)' --project "$P" >/dev/null 2>&1 || \
  gcloud firestore databases create --database='(default)' --location="$REGION" --type=firestore-native --project "$P"

say "Sign-in (Identity Platform, email + password, no self sign-up)"
T=$(gcloud auth print-access-token); AUTH="Authorization: Bearer $T"
curl -sS -o /dev/null -X POST -H "$AUTH" -H "Content-Type: application/json" -H "X-Goog-User-Project: $P" \
  "https://identitytoolkit.googleapis.com/v2/projects/$P/identityPlatform:initializeAuth" -d '{}' || true
sed -e "s/__PROJECT__/$P/g" -e "s/__HOST__/$HOST/g" scripts/idp-config.json > /tmp/idp-stg.json
sed -e "s/__HOST__/$HOST/g" scripts/idp-callback.json > /tmp/idp-stg-cb.json
URL="https://identitytoolkit.googleapis.com/admin/v2/projects/$P/config?updateMask="
curl -sS -X PATCH -H "$AUTH" -H "Content-Type: application/json" -H "X-Goog-User-Project: $P" "${URL}signIn.email,client.permissions,authorizedDomains" -d @/tmp/idp-stg.json > /tmp/idp-out.json
python3 scripts/check-idp.py /tmp/idp-out.json
curl -sS -X PATCH -H "$AUTH" -H "Content-Type: application/json" -H "X-Goog-User-Project: $P" "${URL}notification.sendEmail.callbackUri" -d @/tmp/idp-stg-cb.json > /tmp/idp-out.json
python3 scripts/check-idp.py /tmp/idp-out.json || echo "(email callback not set; continuing)"

say "Sign-in API key (restricted to the test EHR address)"
FILTER='displayName="EdgeClinical staging sign-in"'
KEYNAME=$(gcloud services api-keys list --project "$P" --filter="$FILTER" --format='value(name)' | head -1)
if [ -z "$KEYNAME" ]; then
  gcloud services api-keys create --project "$P" --display-name="EdgeClinical staging sign-in" \
    --api-target=service=identitytoolkit.googleapis.com --api-target=service=securetoken.googleapis.com \
    --allowed-referrers="https://$HOST/*" --format=none
  KEYNAME=$(gcloud services api-keys list --project "$P" --filter="$FILTER" --format='value(name)' | head -1)
fi
KEY=$(gcloud services api-keys get-key-string "$KEYNAME" --project "$P" --format='value(keyString)')

say "Service accounts"
gcloud iam service-accounts describe "$SA" --project "$P" >/dev/null 2>&1 || \
  gcloud iam service-accounts create "$SA_NAME" --project "$P" --display-name "EdgeClinical staging EHR"
for R in roles/datastore.user roles/identitytoolkit.admin; do
  gcloud projects add-iam-policy-binding "$P" --member="serviceAccount:$SA" --role="$R" --condition=None --format=none
done
for s in edge-livekit-key edge-livekit-secret; do
  gcloud secrets add-iam-policy-binding "$s" --project "$P" --member "serviceAccount:$SA" --role roles/secretmanager.secretAccessor --format=none
done
# Source deploys build with the project's default compute account.
gcloud projects add-iam-policy-binding "$P" --member="serviceAccount:$PN-compute@developer.gserviceaccount.com" --role=roles/run.builder --condition=None --format=none

say "Preparing the build with the pinned video SDK ($SDK_VERSION, served from the EHR, not a CDN)"
SRC=$(mktemp -d); git archive HEAD | tar -x -C "$SRC"
( cd "$(mktemp -d)" && npm pack "livekit-client@$SDK_VERSION" --ignore-scripts --silent >/dev/null && tar -xzf "livekit-client-$SDK_VERSION.tgz" \
  && mkdir -p "$SRC/dist/vendor" && cp package/dist/livekit-client.umd.js "$SRC/dist/vendor/" && cp package/LICENSE* "$SRC/dist/vendor/" 2>/dev/null || true )
[ -s "$SRC/dist/vendor/livekit-client.umd.js" ] || { echo "Video SDK download failed. Nothing deployed."; exit 1; }

say "Deploying the test EHR"
gcloud run deploy "$SERVICE" --source "$SRC" --project "$P" --region "$REGION" --quiet \
  --service-account "$SA" --allow-unauthenticated --min-instances 0 --max-instances 1 --memory 512Mi \
  --update-env-vars "GOOGLE_CLOUD_PROJECT=$P,OWNER_EMAIL=$OWNER_EMAIL,WEB_API_KEY=$KEY,SITE_URL=https://$HOST,EDGE_TELEHEALTH_PILOT=true,EDGE_LIVEKIT_URL=$VIDEO_URL,EDGE_TELEHEALTH_TEST_CLINICS=$CLINICS,EDGE_TELEHEALTH_TEST_PATIENTS=$PATIENTS" \
  --update-secrets "EDGE_LIVEKIT_KEY=edge-livekit-key:latest,EDGE_LIVEKIT_SECRET=edge-livekit-secret:latest"
rm -rf "$SRC"

say "DONE"
echo "Test EHR: https://$HOST   (fictional data only)"
echo "Video allowlist: clinics=$CLINICS patients=$PATIENTS"
