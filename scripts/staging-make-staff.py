#!/usr/bin/env python3
"""Test EHR only: point a sign-in email at its staff record (fixes a login that was
invited as a patient by mistake). Usage: python3 scripts/staging-make-staff.py EMAIL"""
import json, subprocess, sys, urllib.request, urllib.parse
P = "edgeclinical-staging"; email = sys.argv[1].lower()
tok = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()
B = f"https://firestore.googleapis.com/v1/projects/{P}/databases/(default)/documents"
H = {"Authorization": "Bearer " + tok, "Content-Type": "application/json"}
def call(url, body=None, method="POST"):
    return json.load(urllib.request.urlopen(urllib.request.Request(url, json.dumps(body).encode() if body is not None else None, H, method=method)))
def query(coll, field=None, value=None):
    q = {"structuredQuery": {"from": [{"collectionId": coll}]}}
    if field: q["structuredQuery"]["where"] = {"fieldFilter": {"field": {"fieldPath": field}, "op": "EQUAL", "value": {"stringValue": value}}}
    return [d["document"] for d in call(B + ":runQuery", q) if d.get("document")]
staff = []
for d in query("records", "coll", "staff"):
    s = json.loads(d["fields"]["data"]["stringValue"])
    if str(s.get("email", "")).lower() == email and s.get("access", {}).get("status") != "Suspended": staff.append(s)
if len(staff) != 1: sys.exit(f"Expected one active staff record with {email}, found {len(staff)}. Nothing changed.")
s = staff[0]
prof = {"kind": "staff", "role": s["role"], "clinic": s["clinic"], "recordId": s["id"]}
sv = lambda f: {"fields": {k: {"stringValue": str(v)} for k, v in f.items()}}
for d in query("users", "email", email):
    f = {k: v.get("stringValue") for k, v in d.get("fields", {}).items()}; f.update(prof)
    call("https://firestore.googleapis.com/v1/" + d["name"], sv(f), "PATCH")
    print("sign-in profile now opens as staff:", s["name"], "|", s["role"])
inv = {"kind": "staff", "role": s["role"], "clinic": s["clinic"], "recordId": s["id"], "invitedBy": "test setup", "at": "fix"}
call(f"{B}/invites/{urllib.parse.quote(email, safe='')}", sv(inv), "PATCH")
print("invitation record set to staff for", email)
