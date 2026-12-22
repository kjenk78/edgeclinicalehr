#!/usr/bin/env bash
# Read-only telehealth health check: video server, live and staging EHR settings. Prints no secrets.
set -uo pipefail
LIVE_P=project-69efb839-3564-4954-bd5; STG_P=edgeclinical-staging; R=us-central1
show_env() { # project service
  gcloud run services describe "$2" --project "$1" --region "$R" --format=json 2>/dev/null | python3 -c '
import json,sys
d=json.load(sys.stdin); env={e["name"]:e for e in d["spec"]["template"]["spec"]["containers"][0].get("env",[])}
def v(k):
  e=env.get(k)
  if not e: return "missing"
  if "value" in e: return e["value"] if k in ("EDGE_TELEHEALTH_PILOT","EDGE_LIVEKIT_URL") else ("set (%d item%s)"%(len([x for x in e["value"].split(",") if x.strip()]),"" if len([x for x in e["value"].split(",") if x.strip()])==1 else "s") if "TEST_" in k else "set")
  return "secret " + e["valueFrom"]["secretKeyRef"]["name"]
for k in ["EDGE_TELEHEALTH_PILOT","EDGE_LIVEKIT_URL","EDGE_LIVEKIT_KEY","EDGE_LIVEKIT_SECRET","EDGE_TELEHEALTH_TEST_CLINICS","EDGE_TELEHEALTH_TEST_PATIENTS"]: print("  %-32s %s"%(k,v(k)))
print("  revision:", d["status"].get("latestReadyRevisionName"))' || echo "  (could not read service)"
}
echo "== Video server (video.edgeclinicalehr.com)"
code=$(curl -s -o /tmp/lk.txt -w "%{http_code}" --max-time 10 https://video.edgeclinicalehr.com/); echo "  HTTPS: $code $(head -c 40 /tmp/lk.txt)"
echo "  VM: $(gcloud compute instances list --project $STG_P --filter=name=edge-livekit --format='value(name,status,EXTERNAL_IP)' 2>/dev/null || echo unknown)"
echo "  TURN/TCP 7881: $(timeout 5 bash -c '</dev/tcp/video.edgeclinicalehr.com/7881' 2>/dev/null && echo open || echo closed)"
echo "  TURN/TLS 443 (turn): $(timeout 5 bash -c '</dev/tcp/video.edgeclinicalehr.com/443' 2>/dev/null && echo open || echo closed)"
echo "== LIVE EHR (edgeclinical-ehr-preview)"; show_env "$LIVE_P" edgeclinical-ehr-preview
echo "== STAGING EHR (edgeclinical-ehr-staging)"; show_env "$STG_P" edgeclinical-ehr-staging
