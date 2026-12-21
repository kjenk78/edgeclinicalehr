#!/usr/bin/env bash
# Give the TEST EHR (staging project) the same email sender as the live EHR, so
# invitations and password emails arrive as normal EdgeClinical emails with
# working links. Copies the live mail settings; the password goes into the
# staging Secret Manager and is never printed. The live EHR is not changed.
set -euo pipefail
LIVE_PROJECT="project-69efb839-3564-4954-bd5"; LIVE_SERVICE="edgeclinical-ehr-preview"
P="edgeclinical-staging"; SERVICE="edgeclinical-ehr-staging"; REGION="us-central1"
SA="edge-ehr-staging@$P.iam.gserviceaccount.com"

gcloud run services describe "$LIVE_SERVICE" --project "$LIVE_PROJECT" --region "$REGION" --format=json > /tmp/live-svc.json
# Each mail setting is either a plain value or a Secret Manager reference in the live project.
python3 - > /tmp/mail-src.txt <<'PY'
import json
env=json.load(open("/tmp/live-svc.json"))["spec"]["template"]["spec"]["containers"][0].get("env",[])
for e in env:
    if e["name"] in ("SMTP_HOST","SMTP_PORT","SMTP_USER","SMTP_PASS","MAIL_FROM"):
        if "value" in e: print(e["name"],"value",e["value"].replace(" ","\u00a0"))
        else:
            r=e.get("valueFrom",{}).get("secretKeyRef",{}); print(e["name"],"secret",r.get("name",""),r.get("key","latest"))
PY
rm -f /tmp/live-svc.json
grep -q '^SMTP_HOST ' /tmp/mail-src.txt && grep -q '^SMTP_PASS ' /tmp/mail-src.txt || { echo "The live EHR has no email sender configured. Nothing changed."; rm -f /tmp/mail-src.txt; exit 1; }

ENVV=""; SECRETS=""
while read -r NAME KIND A B; do
  if [ "$KIND" = "value" ]; then
    V="${A//$'\u00a0'/ }"
    if [ "$NAME" = "SMTP_PASS" ]; then KIND=plain; else ENVV="$ENVV|$NAME=$V"; continue; fi
  fi
  S="edge-$(echo "$NAME" | tr 'A-Z_' 'a-z-')"
  if [ "$KIND" = "plain" ]; then VAL="$V"; else VAL=$(gcloud secrets versions access "${B:-latest}" --secret "$A" --project "$LIVE_PROJECT"); fi
  gcloud secrets describe "$S" --project "$P" >/dev/null 2>&1 || gcloud secrets create "$S" --project "$P" --replication-policy automatic >/dev/null
  printf '%s' "$VAL" | gcloud secrets versions add "$S" --project "$P" --data-file=- >/dev/null
  gcloud secrets add-iam-policy-binding "$S" --project "$P" --member "serviceAccount:$SA" --role roles/secretmanager.secretAccessor --format=none
  SECRETS="$SECRETS,$NAME=$S:latest"; unset VAL
  echo "copied $NAME into staging secret $S"
done < /tmp/mail-src.txt
rm -f /tmp/mail-src.txt

ARGS=()
[ -n "$ENVV" ] && ARGS+=(--update-env-vars "^|^${ENVV#|}")
[ -n "$SECRETS" ] && ARGS+=(--update-secrets "${SECRETS#,}")
gcloud run services update "$SERVICE" --project "$P" --region "$REGION" --quiet "${ARGS[@]}"
echo "DONE: the test EHR now sends email the same way as the live EHR."
