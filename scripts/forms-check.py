#!/usr/bin/env python3
"""Read-only: list the LIVE EHR's form library (titles, type, version, status) and each
clinic's 'forms to sign' setting. No patient data is read. Usage: python3 scripts/forms-check.py"""
import json, subprocess, urllib.request
P = "project-69efb839-3564-4954-bd5"
tok = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()
def q(coll):
    body = {"structuredQuery": {"from": [{"collectionId": "records"}], "where": {"fieldFilter": {"field": {"fieldPath": "coll"}, "op": "EQUAL", "value": {"stringValue": coll}}}}}
    r = urllib.request.Request(f"https://firestore.googleapis.com/v1/projects/{P}/databases/(default)/documents:runQuery", data=json.dumps(body).encode(), headers={"Authorization": "Bearer " + tok, "Content-Type": "application/json"})
    return [json.loads(x["document"]["fields"]["data"]["stringValue"]) for x in json.load(urllib.request.urlopen(r)) if "document" in x]
clinics = {c["id"]: c for c in q("clinics")}
print("== Clinics")
for c in clinics.values(): print(f"  {c['id']}  {c.get('name','')}  forms-to-sign: {'all' if not isinstance(c.get('signForms'), list) else len(c['signForms'])}")
print("== Forms")
for f in sorted(q("formTemplates"), key=lambda f: (f.get("category", ""), f.get("title", ""))):
    cl = "all clinics" if f.get("clinic") == "__all__" else clinics.get(f.get("clinic"), {}).get("name", f.get("clinic"))
    print(f"  [{f.get('status','')}] {f.get('category','')} | {f.get('title','')} | {f.get('kind','')}{' '+f['file']['name'] if f.get('kind')=='file' and f.get('file') else ''} | v{f.get('version','')} | builtin={f.get('builtin','')} | packet={f.get('packet','')} | {cl} | id={f.get('id')}")
