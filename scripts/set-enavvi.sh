#!/usr/bin/env bash
# Connect the live EHR to eNavvi embedded e-prescribing, from the credentials file eNavvi sent.
# You type the eNavvi host and embed key (not secret) and paste the API secret at a hidden prompt.
# The secret is checked with eNavvi first, stored in Secret Manager (never printed), and the EHR
# is updated to use it. Run it once for UAT; run it again with the production values to go live.
set -euo pipefail
P="project-69efb839-3564-4954-bd5"; SVC="edgeclinical-ehr-preview"; REG="us-central1"; SECRET="enavvi-api-secret"
read -rp "Environment (uat or production): " ENVN
[[ "$ENVN" =~ ^(uat|production)$ ]] || { echo "Type uat or production. Nothing changed."; exit 1; }
read -rp "eNavvi host from the credentials file (for example uat.enavvi.com): " HOST
HOST="${HOST#https://}"; HOST="${HOST%%/*}"
[[ "$HOST" =~ ^[a-z0-9.-]+\.[a-z]{2,}$ ]] || { echo "That doesn't look like a host name. Nothing changed."; exit 1; }
read -rp "Embed key from the credentials file: " KEY
[[ "$KEY" =~ ^[A-Za-z0-9_-]{6,200}$ ]] || { echo "That doesn't look like an embed key. Nothing changed."; exit 1; }
read -rsp "Paste the API secret (hidden), then press Enter: " SEC; echo
[ -n "$SEC" ] || { echo "No secret entered. Nothing changed."; exit 1; }
# A read-only call that eNavvi answers 401 for a wrong key/secret pair.
CODE=$(curl -s -o /dev/null -w "%{http_code}" -X POST "https://$HOST/api/embed/prescriber/status" \
  -H "Content-Type: application/json" -H "X-Embed-Key: $KEY" -H "X-Embed-Secret: $SEC" --data '{"email":"connection-check@edgeclinicalehr.com"}')
if [ "$CODE" = "401" ] || [ "$CODE" = "403" ]; then unset SEC; echo "eNavvi did not accept that embed key and secret (HTTP $CODE). Nothing changed."; exit 1; fi
[ "$CODE" = "200" ] || echo "eNavvi answered HTTP $CODE to the connection check; saving anyway."
gcloud secrets describe "$SECRET" --project "$P" >/dev/null 2>&1 || gcloud secrets create "$SECRET" --project "$P" --replication-policy automatic >/dev/null
printf '%s' "$SEC" | gcloud secrets versions add "$SECRET" --project "$P" --data-file=- >/dev/null; unset SEC
SA=$(gcloud run services describe "$SVC" --project "$P" --region "$REG" --format='value(spec.template.spec.serviceAccountName)')
[ -n "$SA" ] || SA="$(gcloud projects describe "$P" --format='value(projectNumber)')-compute@developer.gserviceaccount.com"
gcloud secrets add-iam-policy-binding "$SECRET" --project "$P" --member "serviceAccount:$SA" --role roles/secretmanager.secretAccessor --format=none
gcloud run services update "$SVC" --project "$P" --region "$REG" --quiet \
  --update-env-vars "ENAVVI_HOST=$HOST,ENAVVI_EMBED_KEY=$KEY,ENAVVI_ENV=$ENVN" --update-secrets "ENAVVI_API_SECRET=$SECRET:latest"
echo "DONE: eNavvi ($ENVN) is connected. Open a draft medication order and choose Prescribe in eNavvi."
