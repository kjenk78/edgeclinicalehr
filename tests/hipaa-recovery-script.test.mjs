import {test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
test("native backup review is non-destructive, explicit project and keeps stronger schedules",()=>{
  const r=spawnSync("python3",["-c",`
import importlib.util
s=importlib.util.spec_from_file_location("recover","scripts/hipaa-firestore-recovery.py")
m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
base={"project":"fake-project","database":"(default)","pitr":False,"deleteProtection":False,"schedules":{}}
cmd=m.changes(base);assert len(cmd)==3 and "--enable-pitr" in cmd[0] and "--delete-protection" in cmd[0]
assert "--retention=30d" in cmd[1] and "--retention=84d" in cmd[2]
base.update(pitr=True,deleteProtection=True,schedules={"daily":{"id":"safe","days":35},"weekly":{"id":"safe2","days":90}})
assert not m.changes(base)
base["schedules"]["daily"]["days"]=7
cmd=m.changes(base);assert len(cmd)==1 and "--retention=30d" in cmd[0] and "update" in cmd[0]
assert all("delete" not in c and "restore" not in c for c in cmd)
`],{encoding:"utf8"});assert.equal(r.status,0,r.stderr);
  const denied=spawnSync("python3",["scripts/hipaa-firestore-recovery.py","--project","fake-project","--apply"],{encoding:"utf8"});assert.equal(denied.status,2);assert.match(denied.stderr,/--confirm-project/);
});
