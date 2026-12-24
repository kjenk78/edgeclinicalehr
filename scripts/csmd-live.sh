#!/usr/bin/env bash
# Switch Tennessee CSMD reporting from test to live, starting with dispenses on or after START.
set -euo pipefail
P=project-69efb839-3564-4954-bd5; R=us-central1; S=edgeclinical-ehr-preview
read -rp "Report dispenses on or after (YYYY-MM-DD): " START
[[ "$START" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || { echo "Invalid date. Nothing changed."; exit 1; }
read -rp "Type LIVE to start production reporting to the Tennessee CSMD: " OK
[ "$OK" = "LIVE" ] || { echo "Nothing changed."; exit 1; }
gcloud run services update "$S" --project "$P" --region "$R" --quiet --update-env-vars "^;^CSMD_REPORT_MODE=live;CSMD_REPORT_START=$START"
echo "DONE: CSMD reporting is live from $START."
