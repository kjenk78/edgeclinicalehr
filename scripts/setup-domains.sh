#!/usr/bin/env bash
# Point edgeclinicalehr.com / edgeehr.com (and their www) at the live EHR on Cloud Run.
#   bash scripts/setup-domains.sh            # check ownership, create mappings, print DNS records
# Safe to re-run. Changes nothing in DNS (that is done at Namecheap) and no IAM or sign-in settings.
set -uo pipefail
P=project-69efb839-3564-4954-bd5; R=us-central1; S=edgeclinical-ehr-preview
DOMAINS="${DOMAINS:-www.edgeclinicalehr.com edgeclinicalehr.com www.edgeehr.com edgeehr.com}"
gcloud config set project "$P" >/dev/null 2>&1
echo "== Domains verified as yours in Google (needed before mapping)"
VER=$(gcloud domains list-user-verified --format='value(id)' 2>/dev/null)
echo "${VER:-  (none)}" | sed 's/^/  /'
missing=""
for root in edgeclinicalehr.com edgeehr.com; do
  echo "$VER" | grep -qx "$root" || missing="$missing $root"
done
if [ -n "$missing" ]; then
  echo
  echo "NOT VERIFIED:$missing"
  echo "For each one, run:   gcloud domains verify DOMAIN"
  echo "Open the link it prints, choose 'Domain name provider: Other', copy the TXT record,"
  echo "add it at Namecheap (Advanced DNS > Add new record > TXT, Host @), wait a few minutes, click Verify."
  echo "Then run this script again."
fi
echo
for d in $DOMAINS; do
  root=${d#www.}
  if ! echo "$VER" | grep -qx "$root"; then echo "-- $d: skipped until $root is verified"; continue; fi
  if gcloud beta run domain-mappings describe --domain "$d" --region "$R" >/dev/null 2>&1; then
    echo "-- $d: mapping already exists"
  else
    echo "-- $d: creating mapping to $S"
    gcloud beta run domain-mappings create --service "$S" --domain "$d" --region "$R" --quiet 2>&1 | tail -3
  fi
done
echo
echo "== DNS records to enter at Namecheap (Advanced DNS). Remove the old parking / URL redirect records first."
for d in $DOMAINS; do
  gcloud beta run domain-mappings describe --domain "$d" --region "$R" \
    --format='value(status.resourceRecords)' 2>/dev/null | tr ';' '\n' | sed "s/^/  $d  /" | grep -v "^  $d  $" || true
done
echo
echo "== Certificate / mapping status"
gcloud beta run domain-mappings list --region "$R" --format='table(metadata.name,status.conditions[0].type,status.conditions[0].status,status.conditions[0].message)' 2>/dev/null
