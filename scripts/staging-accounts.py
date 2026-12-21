#!/usr/bin/env python3
"""Test EHR only: list sign-in profiles and invitations (who each login opens as)."""
import json, subprocess, urllib.request
P = "edgeclinical-staging"
tok = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()
B = f"https://firestore.googleapis.com/v1/projects/{P}/databases/(default)/documents"
def docs(coll):
    q = {"structuredQuery": {"from": [{"collectionId": coll}]}}
    r = urllib.request.Request(B + ":runQuery", json.dumps(q).encode(), {"Authorization": "Bearer " + tok, "Content-Type": "application/json"})
    return [(d["document"]["name"].split("/")[-1], {k: v.get("stringValue") for k, v in d["document"].get("fields", {}).items()}) for d in json.load(urllib.request.urlopen(r)) if d.get("document")]
print("== users (signed in at least once)")
for i, f in docs("users"): print(f.get("email"), "|", f.get("kind"), f.get("role"), "| clinic", f.get("clinic"), "| record", f.get("recordId"))
print("== invites")
for i, f in docs("invites"): print(urllib.parse.unquote(i) if False else i, "|", f.get("kind"), f.get("role"), "| record", f.get("recordId"))
