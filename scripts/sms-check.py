#!/usr/bin/env python3
"""Read-only texting check for the LIVE EHR: which Twilio settings are present (names
only), recent texting errors in the EHR log, and the delivery result of Twilio's last
messages (numbers masked). Changes nothing. Usage: python3 scripts/sms-check.py"""
import base64, json, subprocess, urllib.request, urllib.parse
P, SVC, REG = "project-69efb839-3564-4954-bd5", "edgeclinical-ehr-preview", "us-central1"
svc = json.loads(subprocess.check_output(["gcloud", "run", "services", "describe", SVC, "--project", P, "--region", REG, "--format=json"]))
env = svc["spec"]["template"]["spec"]["containers"][0].get("env", [])
def val(name):
    for e in env:
        if e["name"] != name: continue
        if "value" in e: return e["value"]
        r = e.get("valueFrom", {}).get("secretKeyRef", {})
        return subprocess.check_output(["gcloud", "secrets", "versions", "access", r.get("key", "latest"), "--secret", r["name"], "--project", P], text=True).strip()
    return ""
names = ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_API_KEY_SID", "TWILIO_API_KEY_SECRET", "TWILIO_MESSAGING_SERVICE_SID", "TWILIO_FROM", "EDGE_SMS"]
print("== EHR texting settings (present / missing)")
for n in names: print(f"  {n}: {'present' if any(e['name']==n for e in env) else '-'}")
print("== Recent texting errors in the EHR log (24h)")
out = subprocess.run(["gcloud", "logging", "read", 'resource.type="cloud_run_revision" AND (textPayload:"sms" OR textPayload:"Twilio" OR textPayload:"twilio")', "--project", P, "--freshness", "24h", "--limit", "8", "--format=value(timestamp.date('%m-%d %H:%M'),textPayload)"], capture_output=True, text=True).stdout
print("  " + (out.strip().replace("\n", "\n  ") or "(none)"))
sid = val("TWILIO_ACCOUNT_SID")
if not sid: raise SystemExit("No TWILIO_ACCOUNT_SID on the live EHR: texting is not connected.")
user = val("TWILIO_API_KEY_SID") or sid; pw = val("TWILIO_API_KEY_SECRET") if val("TWILIO_API_KEY_SID") else val("TWILIO_AUTH_TOKEN")
auth = "Basic " + base64.b64encode(f"{user}:{pw}".encode()).decode()
def tw(path):
    try: return json.load(urllib.request.urlopen(urllib.request.Request("https://api.twilio.com/2010-04-01/Accounts/" + sid + path, headers={"Authorization": auth})))
    except urllib.error.HTTPError as e: return {"error": e.code, "detail": e.read().decode()[:300]}
acct = tw(".json"); print("== Twilio account:", acct.get("status", acct), "| type:", acct.get("type", ""))
msgs = tw("/Messages.json?PageSize=10")
if "error" in msgs: raise SystemExit(f"Twilio rejected the EHR's credentials: {msgs}")
print("== Last Twilio messages (newest first)")
for m in msgs.get("messages", []):
    print(f"  {m['date_created'][5:22]}  to {'***'+str(m['to'])[-4:]}  {m['status']:<11} error {m.get('error_code') or '-'}  {('' if not m.get('error_message') else m['error_message'])[:60]}")
ms = val("TWILIO_MESSAGING_SERVICE_SID")
if ms:
    try:
        r = json.load(urllib.request.urlopen(urllib.request.Request(f"https://messaging.twilio.com/v1/Services/{ms}/PhoneNumbers", headers={"Authorization": auth})))
        print("== Messaging Service numbers:", len(r.get("phone_numbers", [])))
        r2 = json.load(urllib.request.urlopen(urllib.request.Request(f"https://messaging.twilio.com/v1/Services/{ms}", headers={"Authorization": auth})))
        print("   use case:", r2.get("usecase"), "| us_app_to_person_registered:", r2.get("us_app_to_person_registered"))
    except urllib.error.HTTPError as e: print("== Messaging Service lookup failed:", e.code)
