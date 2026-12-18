import json, sys
d = json.load(open(sys.argv[1]))
if "error" in d:
    print("IDENTITY PLATFORM ERROR:", json.dumps(d["error"])[:600]); sys.exit(1)
print("email sign-in:", d["signIn"]["email"]["enabled"], "| public sign-up disabled:", d["client"]["permissions"].get("disabledUserSignup"))
print("email link goes to:", d.get("notification", {}).get("sendEmail", {}).get("callbackUri"))
