#!/usr/bin/env python3
"""Test EHR only: schedule a telehealth visit starting now between the test
clinician and test patient, and switch the video pilot on for that one clinic
and patient. Fictional data. Usage:
  python3 scripts/staging-telehealth-visit.py PATIENT_EMAIL CLINICIAN_EMAIL [minutes]
"""
import json, subprocess, sys, uuid, urllib.request
from datetime import datetime
from zoneinfo import ZoneInfo

P, SERVICE, REGION = "edgeclinical-staging", "edgeclinical-ehr-staging", "us-central1"
pat_email, doc_email = sys.argv[1].lower(), sys.argv[2].lower()
minutes = int(sys.argv[3]) if len(sys.argv) > 3 else 60
tok = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()
BASE = f"https://firestore.googleapis.com/v1/projects/{P}/databases/(default)/documents"

def call(url, body=None, method="POST"):
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None, method=method,
                                 headers={"Authorization": "Bearer " + tok, "Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(req))

def records(coll):
    q = {"structuredQuery": {"from": [{"collectionId": "records"}], "where": {"fieldFilter": {"field": {"fieldPath": "coll"}, "op": "EQUAL", "value": {"stringValue": coll}}}}}
    out = []
    for r in call(BASE + ":runQuery", q):
        d = r.get("document")
        if d:
            try: out.append(json.loads(d["fields"]["data"]["stringValue"]))
            except Exception: pass
    return out

pats = [p for p in records("patients") if str(p.get("email", "")).lower() == pat_email]
staff = [s for s in records("staff") if str(s.get("email", "")).lower() == doc_email and s.get("access", {}).get("status") != "Suspended"]
if len(pats) != 1: sys.exit(f"Expected one patient with {pat_email}, found {len(pats)}. Nothing changed.")
if len(staff) != 1: sys.exit(f"Expected one active staff member with {doc_email}, found {len(staff)}. Nothing changed.")
pat, doc = pats[0], staff[0]
if pat["clinic"] != doc["clinic"]: sys.exit("The patient and clinician are in different clinics. Nothing changed.")
if doc.get("role") not in ("Clinician", "Supervisor") and not doc.get("isProvider"):
    sys.exit(f"{doc.get('name')} has role {doc.get('role')}; the video pilot needs a Clinician or Supervisor. Nothing changed.")
same = [s for s in records("staff") if s.get("clinic") == doc["clinic"] and s.get("name") == doc["name"] and s.get("access", {}).get("status") != "Suspended"]
if len(same) != 1: sys.exit(f"{len(same)} active staff named {doc['name']}; the pilot needs a unique name. Nothing changed.")
clinic = next(c for c in records("clinics") if c.get("id") == pat["clinic"])
tz = (clinic.get("scheduling") or {}).get("timezone") or "America/Chicago"
now = datetime.now(ZoneInfo(tz))
appt = {"id": "tele-" + uuid.uuid4().hex[:8], "clinic": pat["clinic"], "patient": pat["id"], "date": now.strftime("%Y-%m-%d"),
        "time": now.strftime("%H:%M"), "duration": minutes, "type": "Follow-up", "status": "Scheduled", "mode": "Telehealth",
        "provider": doc["name"], "reason": "Telehealth video test (fictional patient)", "createdBy": "telehealth test setup"}
stamp = datetime.utcnow().isoformat() + "Z"
fields = {k: {"stringValue": v} for k, v in {"coll": "appointments", "rid": appt["id"], "clinic": appt["clinic"], "patient": appt["patient"],
          "data": json.dumps(appt), "updatedAt": stamp, "updatedBy": "telehealth-test-setup"}.items()}
call(f"{BASE}/records/appointments__{appt['id']}", {"fields": fields}, "PATCH")
print(f"Scheduled: {pat.get('name')} with {doc['name']} today {appt['time']} ({tz}), {minutes} min, telehealth.")
subprocess.check_call(["gcloud", "run", "services", "update", SERVICE, "--project", P, "--region", REGION, "--quiet",
    "--update-env-vars", f"EDGE_TELEHEALTH_TEST_CLINICS={pat['clinic']},EDGE_TELEHEALTH_TEST_PATIENTS={pat['id']}"])
print("Video pilot is on for this clinic and patient only.")
