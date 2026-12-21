#!/usr/bin/env bash
# Switch the live EHR to a Twilio API key (Twilio's recommended way). You type the key SID
# (SK..., not secret) and paste the key secret at a hidden prompt. It is checked with Twilio
# first, stored in Secret Manager (never printed), and the old auth token setting is removed.
set -euo pipefail
P="project-69efb839-3564-4954-bd5"; SVC="edgeclinical-ehr-preview"; REG="us-central1"; SECRET="twilio-api-key-secret"
gcloud run services describe "$SVC" --project "$P" --region "$REG" --format=json > /tmp/svc.json
read -r SID TOKREF SA < <(python3 - <<'PY'
import json
s=json.load(open("/tmp/svc.json"))["spec"]["template"]["spec"]; env=s["containers"][0].get("env",[])
se=next((e for e in env if e["name"]=="TWILIO_ACCOUNT_SID"),{})
sid=se.get("value") or ("secret:"+se.get("valueFrom",{}).get("secretKeyRef",{}).get("name","")+":"+se.get("valueFrom",{}).get("secretKeyRef",{}).get("key","latest") if se.get("valueFrom") else "-")
tok=next((e for e in env if e["name"]=="TWILIO_AUTH_TOKEN"),None)
print(sid, "none" if tok is None else ("secret" if tok.get("valueFrom") else "plain"), s.get("serviceAccountName","-"))
PY
)
rm -f /tmp/svc.json
[ "$SID" != "-" ] || { echo "No TWILIO_ACCOUNT_SID on the EHR; nothing changed."; exit 1; }
if [[ "$SID" == secret:* ]]; then IFS=: read -r _ SN SV <<< "$SID"; SID=$(gcloud secrets versions access "${SV:-latest}" --secret "$SN" --project "$P"); fi
echo "Twilio Account SID on the EHR ends with: ...${SID: -6}"
read -rp "Type the API key SID (starts with SK): " KS
[[ "$KS" =~ ^SK[0-9a-fA-F]{32}$ ]] || { echo "That doesn't look like an API key SID (SK + 32 characters). Nothing changed."; exit 1; }
read -rsp "Paste the API key secret (hidden), then press Enter: " KSEC; echo
CODE=$(curl -s -o /dev/null -w "%{http_code}" -u "$KS:$KSEC" "https://api.twilio.com/2010-04-01/Accounts/$SID/Messages.json?PageSize=1")
if [ "$CODE" != "200" ]; then
  echo "Twilio did not accept that API key for account ...${SID: -6} (HTTP $CODE). Nothing changed."
  OWN=$(curl -s -u "$KS:$KSEC" "https://api.twilio.com/2010-04-01/Accounts.json?PageSize=5" | python3 -c 'import sys,json
try:
  a=json.load(sys.stdin).get("accounts",[]); print(", ".join("..."+x["sid"][-6:]+" ("+x.get("status","")+")" for x in a) or "none")
except Exception: print("unknown")')
  echo "This key/secret pair works for account(s): $OWN"
  [ "$OWN" = "none" ] || [ "$OWN" = "unknown" ] && echo "Twilio rejects this SK + secret pair itself: the secret doesn't belong to this key, or the key was made in a non-US region."
  exit 1
fi
echo "Twilio accepted the API key."
gcloud secrets describe "$SECRET" --project "$P" >/dev/null 2>&1 || gcloud secrets create "$SECRET" --project "$P" --replication-policy automatic >/dev/null
printf '%s' "$KSEC" | gcloud secrets versions add "$SECRET" --project "$P" --data-file=- >/dev/null; unset KSEC
if [ "$SA" = "-" ]; then SA="$(gcloud projects describe "$P" --format='value(projectNumber)')-compute@developer.gserviceaccount.com"; fi
gcloud secrets add-iam-policy-binding "$SECRET" --project "$P" --member "serviceAccount:$SA" --role roles/secretmanager.secretAccessor --format=none
ARGS=(--update-env-vars "TWILIO_API_KEY_SID=$KS" --update-secrets "TWILIO_API_KEY_SECRET=$SECRET:latest")
[ "$TOKREF" = "plain" ] && ARGS+=(--remove-env-vars TWILIO_AUTH_TOKEN)
[ "$TOKREF" = "secret" ] && ARGS+=(--remove-secrets TWILIO_AUTH_TOKEN)
gcloud run services update "$SVC" --project "$P" --region "$REG" --quiet "${ARGS[@]}"
echo "DONE: the EHR now texts with the Twilio API key. Send a test text from Settings."
