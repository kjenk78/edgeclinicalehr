#!/usr/bin/env bash
# Make SignalWire the EHR's only texting service (Twilio account closed): turns SignalWire
# live for the configured clinic, removes every TWILIO_* setting, and sends all live traffic
# to the new revision. Secrets are not printed. Run after deploying the current code.
set +x; set -euo pipefail
P=project-69efb839-3564-4954-bd5; R=us-central1; S=edgeclinical-ehr-preview
gcloud run services describe "$S" --project "$P" --region "$R" --format=json > /tmp/svc.json
read -r CLINIC FROM PLAIN SECRETS < <(python3 - <<'PY'
import json
c=json.load(open("/tmp/svc.json"))["spec"]["template"]["spec"]["containers"][0].get("env",[])
v={e["name"]:e.get("value","") for e in c}
tw=[e for e in c if e["name"].startswith("TWILIO_")]
plain=",".join(e["name"] for e in tw if "valueFrom" not in e) or "-"
sec=",".join(e["name"] for e in tw if "valueFrom" in e) or "-"
print(v.get("SIGNALWIRE_CLINIC_ID","-"), v.get("SIGNALWIRE_FROM","-"), plain, sec)
PY
)
rm -f /tmp/svc.json
[ "$CLINIC" != "-" ] || { echo "SignalWire isn't set up on the service. Nothing changed."; exit 1; }
echo "SignalWire clinic: $CLINIC   sending number: $FROM"
echo "Twilio settings to remove: plain=[$PLAIN] secrets=[$SECRETS]"
ARGS=(--update-env-vars "SIGNALWIRE_MODE=live,SIGNALWIRE_LIVE_APPROVED=true")
[ "$PLAIN" = "-" ] || ARGS+=(--remove-env-vars "$PLAIN")
[ "$SECRETS" = "-" ] || ARGS+=(--remove-secrets "$SECRETS")
gcloud run services update "$S" --project "$P" --region "$R" --quiet "${ARGS[@]}"
gcloud run services update-traffic "$S" --project "$P" --region "$R" --to-latest --quiet
gcloud run services describe "$S" --project "$P" --region "$R" --format='value(status.latestReadyRevisionName)'
echo "DONE: SignalWire is the live texting service for clinic $CLINIC; Twilio settings removed."
