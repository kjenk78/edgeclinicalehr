// The CSMD connection test says whether the login or the folder is the problem. No real server: ssh tools are stand-ins.
import test from "node:test";import assert from "node:assert/strict";
import {mkdtempSync,writeFileSync,readFileSync} from "node:fs";import {tmpdir} from "node:os";import {join} from "node:path";import crypto from "node:crypto";
const dir=mkdtempSync(join(tmpdir(),"csmd-msg-")),key=Buffer.from("fictional server key"),fp=crypto.createHash("md5").update(key).digest("hex");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",PATH:dir+":"+process.env.PATH,CSMD_CRED_KEY:crypto.randomBytes(32).toString("base64")});
writeFileSync(join(dir,"ssh-keyscan"),"#!/bin/sh\necho 'sftp.example.invalid ssh-rsa "+key.toString("base64")+"'\n",{mode:0o700});
const server=(out,err,code)=>writeFileSync(join(dir,"sshpass"),"#!/bin/sh\nprev=''\nfor a in \"$@\"; do [ \"$prev\" = '-b' ] && cp \"$a\" '"+join(dir,"batch")+"'; prev=\"$a\"; done\ncat <<'X'\n"+out+"\nX\ncat >&2 <<'X'\n"+err+"\nX\nexit "+code+"\n",{mode:0o700}),batch=()=>readFileSync(join(dir,"batch"),"utf8").trim().split("\n");
const {store}=await import("../lib/store.mjs"),{csmdReportApi}=await import("../lib/csmd-report.mjs");
await store.commit([{coll:"records",id:"clinics__c1",fields:{coll:"clinics",rid:"c1",clinic:"c1",patient:"",data:JSON.stringify({id:"c1",name:"Fictional Clinic"})}}]);
const connect=(folder="/bucket/home/user1")=>csmdReportApi({uid:"o",kind:"admin",email:"o@example.invalid"},"POST","connect",{clinic:"c1",state:"TN",host:"sftp.example.invalid",port:22,user:"user1",password:"made-up $pa'ss",fingerprint:fp,dir:folder}),says=(re,folder)=>assert.rejects(connect(folder),e=>e.status===400&&re.test(e.message));
const home="sftp> pwd\nRemote working directory: /bucket/home/user1";
test("a refused login is only ever called that when the login was refused",async()=>{
 server("","user1@sftp.example.invalid: Permission denied (password,keyboard-interactive).\nConnection closed",255);await says(/refused that username or password/);server("","",5);await says(/refused that username or password/);
});
test("a folder problem says the login worked, and names the login's own folder",async()=>{
 server(home,'remote readdir("/other/"): Permission denied',1);await says(/^Not connected: The login worked, but it isn't allowed.*own folder is \/bucket\/home\/user1\.$/,"/other");
 server(home,"stat remote: No such file or directory",1);await says(/login worked, but that upload folder doesn't exist.*\/bucket\/home\/user1/,"/other");
});
test("a slash stays in the login's own folder; a full path is opened",async()=>{
 server(home+"\nold.dat","",0);assert.deepEqual(await connect("/"),{saved:true,entries:1});assert.deepEqual(batch(),["pwd","ls -1"]);await connect();assert.deepEqual(batch(),["pwd",'cd "/bucket/home/user1/"',"ls -1"]);
});
