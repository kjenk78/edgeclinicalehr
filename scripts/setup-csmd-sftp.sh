#!/usr/bin/env bash
# Set up Tennessee CSMD reporting over SFTP for one clinic. You type the SFTP password at a
# hidden prompt; it is tested against the server, stored in Secret Manager (never printed),
# and the server's host key is pinned. Starts in TEST mode (files marked T, not counted as
# reported). Also schedules the daily submission at 6:13 AM Central.
set +x; set -euo pipefail
P=project-69efb839-3564-4954-bd5; R=us-central1; S=edgeclinical-ehr-preview; SECRET=EdgeCsmdSftpPassword; JOB=edgeclinical-csmd-daily
read -rp "Clinic ID for CSMD reporting [cd932f108]: " CLINIC; CLINIC=${CLINIC:-cd932f108}
[[ "$CLINIC" =~ ^[A-Za-z0-9_-]{1,120}$ ]] || { echo "Invalid clinic ID. Nothing changed."; exit 1; }
read -rp "SFTP host [sftp.tncsmd.com]: " HOST; HOST=${HOST:-sftp.tncsmd.com}
[[ "$HOST" =~ ^[A-Za-z0-9.-]+$ ]] || { echo "Invalid host. Nothing changed."; exit 1; }
read -rp "SFTP username (from Bamboo Health's email): " SUSER
[[ "$SUSER" =~ ^[A-Za-z0-9._-]{3,64}$ ]] || { echo "Invalid username. Nothing changed."; exit 1; }
echo "Reading the server's host key..."
FP=$( { ssh-keyscan -T 15 -t ed25519,ecdsa,rsa "$HOST" 2>/dev/null || true; } | { ssh-keygen -lf - -E sha256 2>/dev/null || true; } | head -1)
[ -n "$FP" ] || { echo "No SFTP server answered at $HOST on port 22. Check the SFTP host in your TNRxReport account (Account > Account Details > SFTP Account). Nothing changed."; exit 1; }
echo "Host key: $FP"
read -rp "Use this host key? It should match what Bamboo Health publishes or support confirms. (y/n): " OK
[[ "$OK" =~ ^[Yy] ]] || { echo "Nothing changed."; exit 1; }
# Pin the MD5 form of the same key: curl accepts it with either SSH library (libssh or libssh2).
KT=$(echo "$FP" | sed -E 's/.*\(([A-Z0-9]+)\)$/\1/' | tr 'A-Z' 'a-z')
KEY=$( { ssh-keyscan -T 15 -t "$KT" "$HOST" 2>/dev/null || true; } | { ssh-keygen -lf - -E md5 2>/dev/null || true; } | head -1 | sed -E 's/.*MD5:([0-9a-f:]+).*/\1/' | tr -d ':')
[[ "$KEY" =~ ^[0-9a-f]{32}$ ]] || { echo "Couldn't read the server key fingerprint. Nothing changed."; exit 1; }
read -rp "Upload folder (full path from Bamboo, or Enter for the home directory): " DIR; DIR=${DIR:-/}
[[ "$DIR" =~ ^/?[A-Za-z0-9._/-]*$ ]] || { echo "Invalid folder. Nothing changed."; exit 1; }
[[ "$DIR" == /* ]] || DIR="/$DIR"; [[ "$DIR" == */ ]] || DIR="$DIR/"
read -rsp "Paste the SFTP password (hidden), then press Enter: " PW; echo
trap 'unset PW' EXIT
CONF=$(mktemp); chmod 600 "$CONF"; printf 'user = "%s:%s"\n' "$SUSER" "$(printf %s "$PW" | sed 's/["\\]/\\&/g')" > "$CONF"
if ! curl -sS --fail --connect-timeout 20 --max-time 60 --hostpubmd5 "$KEY" -K "$CONF" "sftp://$HOST$DIR" -o /tmp/csmd-list.txt 2>/tmp/csmd-err.txt; then
  rm -f "$CONF"; echo "SFTP login failed: $(head -c 300 /tmp/csmd-err.txt). Nothing changed."; rm -f /tmp/csmd-err.txt /tmp/csmd-list.txt; exit 1; fi
rm -f "$CONF" /tmp/csmd-err.txt; echo "SFTP login worked and the upload folder is reachable ($(wc -l < /tmp/csmd-list.txt) entries)."; rm -f /tmp/csmd-list.txt
gcloud secrets describe "$SECRET" --project "$P" >/dev/null 2>&1 || gcloud secrets create "$SECRET" --project "$P" --replication-policy automatic >/dev/null
V=$(printf %s "$PW" | gcloud secrets versions add "$SECRET" --project "$P" --data-file=- --format='value(name)'); unset PW
SA=$(gcloud run services describe "$S" --project "$P" --region "$R" --format='value(spec.template.spec.serviceAccountName)')
[ -n "$SA" ] || SA="$(gcloud projects describe "$P" --format='value(projectNumber)')-compute@developer.gserviceaccount.com"
gcloud secrets add-iam-policy-binding "$SECRET" --project "$P" --member "serviceAccount:$SA" --role roles/secretmanager.secretAccessor --format=none
gcloud run services update "$S" --project "$P" --region "$R" --quiet \
  --update-env-vars "^;^CSMD_SFTP_HOST=$HOST;CSMD_SFTP_USER=$SUSER;CSMD_SFTP_HOSTKEY=$KEY;CSMD_SFTP_DIR=$DIR;CSMD_REPORT_CLINIC=$CLINIC;CSMD_REPORT_MODE=test" \
  --update-secrets "CSMD_SFTP_PASSWORD=$SECRET:${V##*/}"
CK=$(gcloud secrets versions access latest --secret=PacketCronKey --project="$P" 2>/dev/null || true)
URL=$(gcloud run services describe "$S" --region "$R" --project "$P" --format='value(status.url)')
if [ -n "$CK" ]; then
  gcloud services enable cloudscheduler.googleapis.com --project="$P" --quiet
  if gcloud scheduler jobs describe "$JOB" --location="$R" --project="$P" >/dev/null 2>&1; then
    gcloud scheduler jobs update http "$JOB" --location="$R" --project="$P" --schedule="13 6 * * *" --time-zone="America/Chicago" --uri="$URL/api/csmd-report/run" --http-method=POST --update-headers="X-Cron-Key=$CK" --attempt-deadline=300s --quiet --format=none
  else
    gcloud scheduler jobs create http "$JOB" --location="$R" --project="$P" --schedule="13 6 * * *" --time-zone="America/Chicago" --uri="$URL/api/csmd-report/run" --http-method=POST --headers="X-Cron-Key=$CK" --attempt-deadline=300s --quiet --format=none
  fi
  echo "Daily CSMD submission scheduled for 6:13 AM Central (test mode until switched to live)."
else
  echo "No PacketCronKey secret found, so the daily job wasn't scheduled. Use Send now in the EHR."
fi
echo "DONE: CSMD SFTP set up for clinic $CLINIC in TEST mode."
