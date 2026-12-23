#!/usr/bin/env bash
# Replace the SignalWire API token used by the signalwire-pilot test revision.
# You paste the token at a hidden prompt. It is checked with SignalWire first (against the
# Project ID and Space already set), stored as a new Secret Manager version (never printed),
# and the test revision is updated. Live traffic is not changed.
set +x; set -euo pipefail
P=project-69efb839-3564-4954-bd5; R=us-central1; S=edgeclinical-ehr-preview; KEY=EdgeSignalWireApiToken
read -r SPACE PROJ FROM < <(gcloud run services describe "$S" --project "$P" --region "$R" --format=json | python3 -c '
import json,sys
e={x["name"]:x.get("value","") for x in json.load(sys.stdin)["spec"]["template"]["spec"]["containers"][0].get("env",[])}
print(e.get("SIGNALWIRE_SPACE","-"),e.get("SIGNALWIRE_PROJECT_ID","-"),e.get("SIGNALWIRE_FROM","-"))')
[ "$PROJ" != "-" ] || { echo "No SignalWire settings found on the test revision. Nothing changed."; exit 1; }
echo "Space: $SPACE   Project ID: $PROJ   Sending number: $FROM"
read -rsp "Paste the NEW SignalWire API token (hidden), then press Enter: " TOK; echo
trap 'unset TOK' EXIT
CODE=$(curl -s -o /tmp/swn.json -w "%{http_code}" -u "$PROJ:$TOK" "https://$SPACE/api/laml/2010-04-01/Accounts/$PROJ/IncomingPhoneNumbers.json?PageSize=50" || true)
if [ "$CODE" != "200" ]; then
  rm -f /tmp/swn.json
  echo "SignalWire refused this token for Project $PROJ on $SPACE (HTTP $CODE). Nothing changed."
  echo "Check: the token was created in THIS project (API Credentials page shows the same Project ID),"
  echo "it has Messaging (and Numbers) access, and the Project ID above matches that page."
  exit 1
fi
HAS=$(python3 -c 'import json,sys;d=json.load(open("/tmp/swn.json"));print("yes" if any(n.get("phone_number")==sys.argv[1] for n in d.get("incoming_phone_numbers",[])) else "no")' "$FROM"); rm -f /tmp/swn.json
echo "SignalWire accepted the token. Sending number found in this project: $HAS"
V=$(printf %s "$TOK" | gcloud secrets versions add "$KEY" --project "$P" --data-file=- --format='value(name)'); V=${V##*/}; unset TOK
gcloud run services update "$S" --project "$P" --region "$R" --no-traffic --tag=signalwire-pilot --update-secrets "SIGNALWIRE_API_TOKEN=$KEY:$V" --quiet
echo "DONE: test revision now uses token version $V. Live traffic unchanged. Old token versions can be disabled after the test works."
