#!/usr/bin/env bash
# Replace the SignalWire API token and/or webhook signing key used by the signalwire-pilot
# test revision. Each is pasted at a hidden prompt; the token is checked with SignalWire first.
# New Secret Manager versions are added (never printed) and the test revision is updated.
# Live traffic is not changed.
set +x; set -euo pipefail
P=project-69efb839-3564-4954-bd5; R=us-central1; S=edgeclinical-ehr-preview
gcloud auth print-access-token >/dev/null 2>&1 || { echo "Cloud Shell isn't signed in to Google Cloud. Run: gcloud auth login   (or click Authorize), then run this again."; exit 1; }
read -r SPACE PROJ FROM < <(gcloud run services describe "$S" --project "$P" --region "$R" --format=json | python3 -c '
import json,sys
e={x["name"]:x.get("value","") for x in json.load(sys.stdin)["spec"]["template"]["spec"]["containers"][0].get("env",[])}
print(e.get("SIGNALWIRE_SPACE","-"),e.get("SIGNALWIRE_PROJECT_ID","-"),e.get("SIGNALWIRE_FROM","-"))')
[ "$PROJ" != "-" ] || { echo "No SignalWire settings found on the test revision. Nothing changed."; exit 1; }
echo "Space: $SPACE   Project ID: $PROJ   Sending number: $FROM"
UPD=()
read -rp "Replace the API token? (y/n): " A
if [[ "$A" =~ ^[Yy] ]]; then
  read -rsp "Paste the NEW SignalWire API token (hidden), then press Enter: " TOK; echo
  CODE=$(curl -s -o /tmp/swn.json -w "%{http_code}" -u "$PROJ:$TOK" "https://$SPACE/api/laml/2010-04-01/Accounts/$PROJ/IncomingPhoneNumbers.json?PageSize=50" || true)
  if [ "$CODE" != "200" ]; then
    rm -f /tmp/swn.json; unset TOK
    echo "SignalWire refused this token for Project $PROJ on $SPACE (HTTP $CODE). Nothing changed."
    echo "Check the token was created in this project and has Messaging (and Numbers) access."
    exit 1
  fi
  HAS=$(python3 -c 'import json,sys;d=json.load(open("/tmp/swn.json"));print("yes" if any(n.get("phone_number")==sys.argv[1] for n in d.get("incoming_phone_numbers",[])) else "no")' "$FROM"); rm -f /tmp/swn.json
  echo "SignalWire accepted the token. Sending number found in this project: $HAS"
  V=$(printf %s "$TOK" | gcloud secrets versions add EdgeSignalWireApiToken --project "$P" --data-file=- --format='value(name)'); unset TOK
  UPD+=("SIGNALWIRE_API_TOKEN=EdgeSignalWireApiToken:${V##*/}")
fi
read -rp "Replace the webhook signing key? (y/n): " B
if [[ "$B" =~ ^[Yy] ]]; then
  read -rsp "Paste the Signing Key from SignalWire API Credentials (hidden), then press Enter: " SK; echo
  [ -n "$SK" ] || { echo "Empty signing key. Nothing changed."; exit 1; }
  [[ "$SK" == swapi_* || "$SK" == PT* ]] && { unset SK; echo "That looks like an API token, not the Signing Key. Nothing changed."; exit 1; }
  V=$(printf %s "$SK" | gcloud secrets versions add EdgeSignalWireSigningKey --project "$P" --data-file=- --format='value(name)'); unset SK
  UPD+=("SIGNALWIRE_SIGNING_KEY=EdgeSignalWireSigningKey:${V##*/}")
fi
[ ${#UPD[@]} -gt 0 ] || { echo "Nothing to change."; exit 0; }
IFS=,; gcloud run services update "$S" --project "$P" --region "$R" --no-traffic --tag=signalwire-pilot --update-secrets "${UPD[*]}" --quiet; unset IFS
echo "DONE: test revision updated (${#UPD[@]} setting(s)). Live traffic unchanged."
