#!/usr/bin/env python3
"""Read-only Firestore recovery readiness; opt-in, non-destructive setup only."""
import argparse, json, re, subprocess, sys

def call(project, args, run=subprocess.run):
    result=run(["gcloud", *args, "--project="+project, "--format=json"],check=True,capture_output=True,text=True)
    return json.loads(result.stdout or "null")
def duration_days(value):
    if not isinstance(value,str) or not re.fullmatch(r"\d+(?:\.\d+)?s",value): raise ValueError("Unrecognized schedule retention; review in Cloud Console.")
    return float(value[:-1])/86400
def review(project, database, run=subprocess.run):
    db=call(project,["firestore","databases","describe","--database="+database],run)
    if db.get("name") != f"projects/{project}/databases/{database}" or db.get("type")!="FIRESTORE_NATIVE":
        raise ValueError("Unexpected database identity or type; no changes made.")
    schedules=call(project,["firestore","backups","schedules","list","--database="+database],run) or []
    if not isinstance(schedules,list):raise ValueError("Unexpected schedules response; no changes made.")
    found={}
    for s in schedules:
        kind="daily" if "dailyRecurrence" in s else "weekly" if "weeklyRecurrence" in s else None
        if not kind or kind in found:raise ValueError("Unrecognized or duplicate backup schedule; review in Cloud Console.")
        prefix=f"projects/{project}/databases/{database}/backupSchedules/"
        if not str(s.get("name","")).startswith(prefix):raise ValueError("Unexpected backup schedule scope.")
        ident=s["name"].removeprefix(prefix)
        if not re.fullmatch(r"[0-9A-Za-z-]{1,120}",ident):raise ValueError("Unexpected backup schedule ID.")
        found[kind]={"id":ident,"days":duration_days(s.get("retention"))}
    backups=call(project,["firestore","backups","list","--location="+db["locationId"]],run) or []
    if not isinstance(backups,list):raise ValueError("Unexpected backups response.")
    ready=[b for b in backups if b.get("database")==db["name"] and b.get("state")=="READY"]
    latest=max((x.get("snapshotTime","") for x in ready),default="")
    return {"project":project,"database":database,"location":db["locationId"],"pitr":db.get("pointInTimeRecoveryEnablement")=="POINT_IN_TIME_RECOVERY_ENABLED",
            "deleteProtection":db.get("deleteProtectionState")=="DELETE_PROTECTION_ENABLED","schedules":found,"readyBackupCount":len(ready),"latestReadyBackup":latest}
def changes(status,daily=30,weekly=84):
    db="--database="+status["database"]
    commands=[]
    flags=[]
    if not status["pitr"]:flags.append("--enable-pitr")
    if not status["deleteProtection"]:flags.append("--delete-protection")
    if flags:commands.append(["firestore","databases","update",db,*flags])
    for kind,days in (("daily",daily),("weekly",weekly)):
        item=status["schedules"].get(kind)
        if item is None:commands.append(["firestore","backups","schedules","create",db,"--retention="+str(days)+"d","--recurrence="+kind,*(["--day-of-week=MON"] if kind=="weekly" else [])])
        elif item["days"]<days:commands.append(["firestore","backups","schedules","update",db,"--backup-schedule="+item["id"],"--retention="+str(days)+"d"])
        # Keep longer retention and existing weekly day; never delete or shorten.
    return commands
def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--project",required=True);p.add_argument("--database",default="(default)")
    p.add_argument("--apply",action="store_true");p.add_argument("--confirm-project")
    a=p.parse_args()
    if not re.fullmatch(r"[a-z][a-z0-9-]{4,29}",a.project) or not (a.database=="(default)" or re.fullmatch(r"[a-z][a-z0-9-]{2,62}",a.database)):p.error("Use an explicit valid project and database ID.")
    if a.apply and a.confirm_project!=a.project:p.error("--apply requires --confirm-project matching --project exactly. Backup and PITR storage incur charges.")
    try:
        status=review(a.project,a.database);plan=changes(status)
        print(json.dumps({"mode":"apply" if a.apply else "read-only","observed":status,"proposedChanges":plan,"note":"Schedules alone are not proof of successful backups or restoration."},indent=2))
        if a.apply:
            for cmd in plan:call(a.project,cmd)
            final=review(a.project,a.database)
            print(json.dumps({"verifiedConfiguration":final,"remainingChanges":changes(final),"restoreTest":"not performed"},indent=2))
            if changes(final):return 2
        return 0
    except (ValueError,KeyError,FileNotFoundError,subprocess.CalledProcessError) as e:
        print("Recovery review could not complete. Check gcloud installation, IAM and project identity. No deletion or restore was attempted.",file=sys.stderr)
        return 2
if __name__=="__main__":sys.exit(main())
