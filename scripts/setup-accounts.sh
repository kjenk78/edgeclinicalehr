#!/usr/bin/env bash
# One-time Google Cloud setup for real EdgeClinical EHR accounts, then deploy.
# Run from Cloud Shell in the repo folder:
#   OWNER_EMAIL=<owner address> bash scripts/setup-accounts.sh
set -euo pipefail
: "${OWNER_EMAIL:?Set OWNER_EMAIL to the owner admin address}"
P=project-69efb839-3564-4954-bd5
REGION=us-central1
SERVICE=edgeclinical-ehr-preview
HOST=edgeclinical-ehr-preview-300556537572.us-central1.run.app
SA=300556537572-compute@developer.gserviceaccount.com
gcloud config set project "$P" >/dev/null

echo "== 1/6 Enabling Identity Platform, Firestore and API Keys"
gcloud services enable identitytoolkit.googleapis.com firestore.googleapis.com apikeys.googleapis.com

echo "== 2/6 Firestore database"
if gcloud firestore databases describe --database='(default)' >/dev/null 2>&1; then
  echo "exists"
else
  gcloud firestore databases create --database='(default)' --location="$REGION" --type=firestore-native
fi

echo "== 3/6 Identity Platform"
T=$(gcloud auth print-access-token)
AUTH="Authorization: Bearer $T"
curl -sS -X POST -H "$AUTH" -H "Content-Type: application/json" -H "X-Goog-User-Project: $P" \
  "https://identitytoolkit.googleapis.com/v2/projects/$P/identityPlatform:initializeAuth" -d '{}' || true
echo
sed -e "s/__PROJECT__/$P/g" -e "s/__HOST__/$HOST/g" scripts/idp-config.json > /tmp/idp.json
URL="https://identitytoolkit.googleapis.com/admin/v2/projects/$P/config?updateMask="
BASE="signIn.email,client.permissions,authorizedDomains,notification.sendEmail.callbackUri"
TPL=",notification.sendEmail.resetPasswordTemplate.senderDisplayName,notification.sendEmail.resetPasswordTemplate.subject"
patch() { curl -sS -X PATCH -H "$AUTH" -H "Content-Type: application/json" -H "X-Goog-User-Project: $P" "$URL$1" -d @/tmp/idp.json > /tmp/idp-out.json; }
patch "$BASE$TPL"
if ! python3 scripts/check-idp.py /tmp/idp-out.json; then
  echo "(email wording is locked by Google; keeping its standard email)"
  patch "$BASE"
  python3 scripts/check-idp.py /tmp/idp-out.json
fi

echo "== 4/6 Sign-in API key (restricted)"
FILTER='displayName="EdgeClinical web sign-in"'
KEYNAME=$(gcloud services api-keys list --filter="$FILTER" --format='value(name)' | head -1)
if [ -z "$KEYNAME" ]; then
  gcloud services api-keys create --display-name="EdgeClinical web sign-in" \
    --api-target=service=identitytoolkit.googleapis.com --api-target=service=securetoken.googleapis.com \
    --allowed-referrers="https://$HOST/*,https://edgeclinicalehr.com/*" --format=none
  KEYNAME=$(gcloud services api-keys list --filter="$FILTER" --format='value(name)' | head -1)
fi
KEY=$(gcloud services api-keys get-key-string "$KEYNAME" --format='value(keyString)')
echo "key ready"

echo "== 5/6 Service account permissions"
for R in roles/datastore.user roles/identitytoolkit.admin; do
  gcloud projects add-iam-policy-binding "$P" --member="serviceAccount:$SA" --role="$R" --condition=None --format=none
  echo "granted $R"
done

echo "== 6/6 Deploy"
gcloud run deploy "$SERVICE" --source . --region "$REGION" --quiet \
  --update-env-vars="GOOGLE_CLOUD_PROJECT=$P,OWNER_EMAIL=$OWNER_EMAIL,WEB_API_KEY=$KEY"
sleep 5
curl -sS "https://$HOST/api/config" | grep -q '"apiKey":"A' && echo "key served: yes" || echo "key served: NO"
echo "SETUP DONE"
