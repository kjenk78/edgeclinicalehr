#!/usr/bin/env bash
# Replace the live EHR's Twilio Auth Token. You paste it at a hidden prompt; it is checked
# with Twilio first, stored in Secret Manager (never printed), and the EHR is updated to use it.
set -euo pipefail
P="project-69efb839-3564-4954-bd5"; SVC="edgeclinical-ehr-preview"; REG="us-central1"; SECRET="twilio-auth-token"
gcloud run services describe "$SVC" --project "$P" --region "$REG" --format=json > /tmp/svc.json
read -r SID REF SA < <(python3 - <<'PY'
import json
s=json.load(open("/tmp/svc.json"))["spec"]["template"]["spec"]; env=s["containers"][0].get("env",[])
se=next((e for e in env if e["name"]=="TWILIO_ACCOUNT_SID"),{})
sid=se.get("value") or ("secret:"+se.get("valueFrom",{}).get("secretKeyRef",{}).get("name","")+":"+se.get("valueFrom",{}).get("secretKeyRef",{}).get("key","latest") if se.get("valueFrom") else "")
tok=next((e for e in env if e["name"]=="TWILIO_AUTH_TOKEN"),{})
ref=tok.get("valueFrom",{}).get("secretKeyRef",{}).get("name","-")
print(sid or "-", ref, s.get("serviceAccountName","-"))
PY
)
rm -f /tmp/svc.json
[ "$SID" != "-" ] || { echo "No TWILIO_ACCOUNT_SID on the EHR; nothing changed."; exit 1; }
if [[ "$SID" == secret:* ]]; then IFS=: read -r _ SN SV <<< "$SID"; SID=$(gcloud secrets versions access "${SV:-latest}" --secret "$SN" --project "$P"); fi
echo "Twilio Account SID on the EHR ends with: ...${SID: -6}"
read -rsp "Paste the Auth Token for that account (hidden), then press Enter: " T; echo
CODE=$(curl -s -o /dev/null -w "%{http_code}" -u "$SID:$T" "https://api.twilio.com/2010-04-01/Accounts/$SID.json")
[ "$CODE" = "200" ] || { echo "Twilio did not accept that token for this account (HTTP $CODE). Nothing changed."; exit 1; }
echo "Twilio accepted the token."
if [ "$REF" != "-" ]; then SECRET="$REF"; fi
gcloud secrets describe "$SECRET" --project "$P" >/dev/null 2>&1 || gcloud secrets create "$SECRET" --project "$P" --replication-policy automatic >/dev/null
printf '%s' "$T" | gcloud secrets versions add "$SECRET" --project "$P" --data-file=- >/dev/null; unset T
if [ "$SA" = "-" ]; then SA="$(gcloud projects describe "$P" --format='value(projectNumber)')-compute@developer.gserviceaccount.com"; fi
gcloud secrets add-iam-policy-binding "$SECRET" --project "$P" --member "serviceAccount:$SA" --role roles/secretmanager.secretAccessor --format=none
if [ "$REF" = "-" ]; then
  gcloud run services update "$SVC" --project "$P" --region "$REG" --quiet --remove-env-vars TWILIO_AUTH_TOKEN
fi
gcloud run services update "$SVC" --project "$P" --region "$REG" --quiet --update-secrets "TWILIO_AUTH_TOKEN=$SECRET:latest"
echo "DONE: the EHR now uses the new Twilio token. Send a test text from Settings."
