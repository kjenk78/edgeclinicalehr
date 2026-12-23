#!/usr/bin/env bash
# Switch the live EHR's texting to SignalWire. You type the Space URL, Project ID and the
# number to send from; you paste the API token at a hidden prompt. The token is checked with
# SignalWire first, stored in Secret Manager (never printed), and Twilio settings stay as a
# fallback (SignalWire is used whenever its settings are present).
set -euo pipefail
P="project-69efb839-3564-4954-bd5"; SVC="edgeclinical-ehr-preview"; REG="us-central1"; SECRET="signalwire-api-token"
read -rp "SignalWire Space URL [aprn-edge-inc.signalwire.com]: " SPACE; SPACE=${SPACE:-aprn-edge-inc.signalwire.com}
SPACE=${SPACE#https://}; SPACE=${SPACE%%/*}
[[ "$SPACE" =~ ^[a-z0-9-]+\.signalwire\.com$ ]] || { echo "Space URL should look like yourspace.signalwire.com. Nothing changed."; exit 1; }
read -rp "Project ID (API Credentials page, a UUID): " PROJ
[[ "$PROJ" =~ ^[0-9a-fA-F-]{36}$ ]] || { echo "That doesn't look like a Project ID (36-character UUID). Nothing changed."; exit 1; }
read -rp "Send-from number [+18888661347]: " FROM; FROM=${FROM:-+18888661347}
[[ "$FROM" =~ ^\+1[0-9]{10}$ ]] || { echo "Number must look like +1XXXXXXXXXX. Nothing changed."; exit 1; }
read -rsp "Paste the API token (hidden), then press Enter: " TOK; echo
CODE=$(curl -s -o /tmp/sw.json -w "%{http_code}" -u "$PROJ:$TOK" "https://$SPACE/api/laml/2010-04-01/Accounts/$PROJ/IncomingPhoneNumbers.json?PageSize=50")
if [ "$CODE" != "200" ]; then rm -f /tmp/sw.json; echo "SignalWire did not accept that Project ID + token for $SPACE (HTTP $CODE). Nothing changed."; exit 1; fi
if ! python3 -c 'import json,sys;d=json.load(open("/tmp/sw.json"));sys.exit(0 if any(n.get("phone_number")==sys.argv[1] for n in d.get("incoming_phone_numbers",[])) else 1)' "$FROM"; then
  rm -f /tmp/sw.json; echo "SignalWire accepted the token, but $FROM isn't a number in this project. Nothing changed."; exit 1; fi
rm -f /tmp/sw.json; echo "SignalWire accepted the token and owns $FROM."
gcloud secrets describe "$SECRET" --project "$P" >/dev/null 2>&1 || gcloud secrets create "$SECRET" --project "$P" --replication-policy automatic >/dev/null
printf '%s' "$TOK" | gcloud secrets versions add "$SECRET" --project "$P" --data-file=- >/dev/null; unset TOK
SA=$(gcloud run services describe "$SVC" --project "$P" --region "$REG" --format='value(spec.template.spec.serviceAccountName)')
[ -n "$SA" ] || SA="$(gcloud projects describe "$P" --format='value(projectNumber)')-compute@developer.gserviceaccount.com"
gcloud secrets add-iam-policy-binding "$SECRET" --project "$P" --member "serviceAccount:$SA" --role roles/secretmanager.secretAccessor --format=none
gcloud run services update "$SVC" --project "$P" --region "$REG" --quiet \
  --update-env-vars "SIGNALWIRE_SPACE=$SPACE,SIGNALWIRE_PROJECT_ID=$PROJ,SIGNALWIRE_FROM=$FROM" \
  --update-secrets "SIGNALWIRE_API_TOKEN=$SECRET:latest"
echo "DONE: the EHR now texts through SignalWire from $FROM. Send a test text from Settings."
