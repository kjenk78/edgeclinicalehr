#!/usr/bin/env bash
# Read-only: lists a clinic's staff roles and whether each record is linked to the
# organization administrator login (for CSMD checks and signing PINs). Usage: bash scripts/staff-roles.sh <clinicId>
set -euo pipefail
CLINIC="${1:?clinic id}"; PROJECT=$(gcloud config get-value project 2>/dev/null)
OWNER=$(gcloud run services describe edgeclinical-ehr-preview --region us-central1 --format=json | python3 -c "import sys,json;e=json.load(sys.stdin)['spec']['template']['spec']['containers'][0].get('env',[]);print(next((x.get('value','') for x in e if x['name']=='OWNER_EMAIL'),''))")
TOKEN=$(gcloud auth print-access-token)
Q='{"structuredQuery":{"from":[{"collectionId":"records"}],"where":{"compositeFilter":{"op":"AND","filters":[{"fieldFilter":{"field":{"fieldPath":"coll"},"op":"EQUAL","value":{"stringValue":"staff"}}},{"fieldFilter":{"field":{"fieldPath":"clinic"},"op":"EQUAL","value":{"stringValue":"'"$CLINIC"'"}}}]}}}}'
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  "https://firestore.googleapis.com/v1/projects/$PROJECT/databases/(default)/documents:runQuery" -d "$Q" | OWNER="$OWNER" python3 -c '
import sys,json,os
o=os.environ["OWNER"].lower()
print("Admin login set:",bool(o))
print("%-28s %-18s %-9s %-12s %-12s %s"%("Name","Role","Provider","Linked(me)","Email=admin","Status"))
for r in json.load(sys.stdin):
  if "document" not in r: continue
  d=json.loads(r["document"]["fields"]["data"]["stringValue"])
  print("%-28s %-18s %-9s %-12s %-12s %s"%(str(d.get("name",""))[:28],d.get("role",""),bool(d.get("isProvider")),str(d.get("adminLink","")).lower()==o and bool(o),str(d.get("email","")).lower()==o and bool(o),(d.get("access") or {}).get("status","Active")))
'
