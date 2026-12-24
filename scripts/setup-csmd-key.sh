#!/usr/bin/env bash
# One-time: create the key that encrypts CSMD SFTP passwords saved from the EHR, and give it
# to the service. The key is random, stored only in Secret Manager, and never printed.
set +x; set -euo pipefail
P=project-69efb839-3564-4954-bd5; R=us-central1; S=edgeclinical-ehr-preview; SECRET=EdgeCsmdCredKey
if gcloud secrets describe "$SECRET" --project "$P" >/dev/null 2>&1; then echo "Key already exists; reusing it."; else
  gcloud secrets create "$SECRET" --project "$P" --replication-policy automatic >/dev/null
  head -c 32 /dev/urandom | base64 | tr -d '\n' | gcloud secrets versions add "$SECRET" --project "$P" --data-file=- >/dev/null
fi
SA=$(gcloud run services describe "$S" --project "$P" --region "$R" --format='value(spec.template.spec.serviceAccountName)')
[ -n "$SA" ] || SA="$(gcloud projects describe "$P" --format='value(projectNumber)')-compute@developer.gserviceaccount.com"
gcloud secrets add-iam-policy-binding "$SECRET" --project "$P" --member "serviceAccount:$SA" --role roles/secretmanager.secretAccessor --format=none
gcloud run services update "$S" --project "$P" --region "$R" --quiet --update-secrets "CSMD_CRED_KEY=$SECRET:1" --format=none
echo "DONE: CSMD credential encryption is set up."
