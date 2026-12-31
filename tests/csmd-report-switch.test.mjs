import {test,beforeEach,after} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,writeFileSync,readFileSync,rmSync,existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import crypto from "node:crypto";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {store}=await import("../lib/store.mjs");
const {saveRecords}=await import("../lib/api.mjs");
const {clinicConfig,csmdReportApi,runCsmdDaily}=await import("../lib/csmd-report.mjs");
const dir=mkdtempSync(join(tmpdir(),"csmd-switch-")),scan=join(dir,"scanned"),uploads=join(dir,"uploaded");
const originalPath=process.env.PATH,publicKey=Buffer.from("fictional-public-key").toString("base64");
const hostKey=crypto.createHash("sha256").update(Buffer.from(publicKey,"base64")).digest("base64").replace(/=+$/,"");
const credKey=Buffer.alloc(32,17);
const iv=Buffer.alloc(12,5),cipher=crypto.createCipheriv("aes-256-gcm",credKey,iv),ct=Buffer.concat([cipher.update("fictional-pass"),cipher.final()]);
const sealed=[iv,cipher.getAuthTag(),ct].map(b=>b.toString("base64")).join(".");
writeFileSync(join(dir,"ssh-keyscan"),"#!/bin/sh\ncat >/dev/null\nprintf 'scan\\n' >> '"+scan+"'\nprintf 'mock.invalid ssh-ed25519 "+publicKey+"\\n'\n",{mode:0o700});
writeFileSync(join(dir,"sshpass"),"#!/bin/sh\ncat >/dev/null\nprintf 'upload\\n' >> '"+uploads+"'\nexit 0\n",{mode:0o700});
const admin={uid:"admin",kind:"admin",role:"Administrator"};
const C="clinic-one",OTHER="clinic-two",row=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,rid:item.id,clinic:coll==="clinics"?item.id:item.clinic,patient:coll==="patients"?item.id:item.patient||"",data:JSON.stringify(item)}});
const status=c=>csmdReportApi(admin,"GET","status",null,new URLSearchParams({clinic:c}));
const post=(c,action,extra={})=>csmdReportApi(admin,"POST",action,{clinic:c,...extra});
const send=(c,mode)=>post(c,"send",{mode,to:"2020-01-03"});
const logs=c=>store.query("csmdSubmissions",[["clinic",c]]);
const n=p=>existsSync(p)?readFileSync(p,"utf8").trim().split("\n").length:0;
const clinic=(id,enabled=true,extra={})=>({id,name:"Fictional Clinic",address:"1 Example St, Nashville, TN 37201",phone:"6155550100",csmd:{enabled},...extra});
const seed=async(c,enabled=true,dispense=false,extra={})=>{
  await store.commit([row("clinics",clinic(c,enabled,extra)),
    {coll:"csmdSiteSetup",id:c,fields:{clinic:c,planned:"true",reportingState:"TN",dispenserType:"prescribing-dispenser",method:"sftp",dispenserName:"Fictional Clinic",dea:"AB1234567",street:"1 Example St",city:"Nashville",locationState:"TN",zip:"37201",phone:"6155550100",contactName:"Fictional Contact",contactEmail:"fictional@example.invalid",contactPhone:"6155550100"}}]);
  if(dispense)await store.commit([row("patients",{id:c+"-p",clinic:c,name:"Synthetic Person",dob:"1980-01-01",phone:"6155550111",addr:{line1:"2 Example St",city:"Nashville",state:"TN",zip:"37201"}}),row("providerCredentials",{id:c+"-cred",clinic:c,provider:"Synthetic Provider",dea:[{number:"AB1234567",state:"TN"}]}),row("dispenses",{id:c+"-d",clinic:c,patient:c+"-p",item:"phen",name:"Fictional Schedule IV medicine",date:"2020-01-02",quantity:30,unit:"tablet",dose:"1 tab",frequency:"daily",provider:"Synthetic Provider"}),{coll:"csmdCatalog",id:c+"-catalog",fields:{clinic:c,item:"phen",schedule:"IV",ndc:"00000000001"}}]);
};
const setTools=(c,enabled)=>post(c,"toggle",{expected:!enabled,enabled});
const connect=async(c,enabled="true",mode="live")=>store.commit([{coll:"csmdConnections",id:c,fields:{clinic:c,enabled,state:"TN",host:"mock.invalid",port:"22",dir:"/",user:"fictional",pass:sealed,hostKey,mode,start:"2020-01-01"}}]);

beforeEach(async()=>{
  for(const coll of ["records","csmdConnections","csmdReportingPolicies","csmdSiteSetup","csmdCatalog","csmdSubmissions","csmdReportFixes","csmdReview"])await store.commit((await store.query(coll)).map(x=>({coll,id:x._id,delete:true})));
  rmSync(scan,{force:true});rmSync(uploads,{force:true});
  Object.assign(process.env,{PATH:dir+":"+originalPath,CSMD_REPORT_CLINIC:C,CSMD_REPORT_MODE:"live",CSMD_REPORT_START:"2020-01-01",CSMD_SFTP_HOST:"mock.invalid",CSMD_SFTP_USER:"fictional",CSMD_SFTP_PASSWORD:"fictional-pass",CSMD_SFTP_HOSTKEY:hostKey,CSMD_CRED_KEY:credKey.toString("base64")});
});
after(()=>{process.env.PATH=originalPath;rmSync(dir,{recursive:true,force:true})});

test("OFF blocks cloud-configured test/live/zero uploads and keeps history and credentials",async()=>{
  await seed(C,true);assert.equal((await send(C,"live")).status,"Sent");assert.equal(n(uploads),1);
  const previous=await logs(C);assert.equal(previous[0].zero,"true");
  await setTools(C,false);const r=await status(C);
  assert.equal(r.configured.source,"cloud");assert.equal(r.configured.toolsEnabled,false);assert.equal(r.configured.clinicIsReporting,false);
  assert.equal(r.canSendTest,false);assert.equal(r.canSendLive,false);assert.equal(r.canPreview,false);assert.equal(r.logs.length,1);
  await assert.rejects(send(C,"test"),/turned off/i);await assert.rejects(send(C,"live"),/turned off/i);
  assert.match((await runCsmdDaily())[C],/^skipped:.*turned off/i);
  assert.equal(n(scan),1);assert.equal(n(uploads),1);assert.deepEqual(await logs(C),previous);
  assert.equal(process.env.CSMD_SFTP_PASSWORD,"fictional-pass");
  await setTools(C,true);assert.equal((await status(C)).canSendLive,true);
  assert.equal((await send(C,"test")).status,"Sent");assert.equal(n(uploads),2);
});
test("OFF blocks connected EHR reports containing dispensing data; unrelated clinic continues",async()=>{
  await seed(C,false,true);await connect(C);await seed(OTHER,true,true);await connect(OTHER,"true","test");
  await assert.rejects(send(C,"live"),/turned off/i);await assert.rejects(send(C,"test"),/turned off/i);
  const daily=await runCsmdDaily();assert.match(daily[C],/^skipped/);assert.equal(daily[OTHER],"Sent");
  assert.equal(n(scan),1);assert.equal(n(uploads),1);assert.equal((await logs(C)).length,0);
  assert.equal((await logs(OTHER))[0].records,"1");
  assert.equal((await store.get("csmdConnections",C)).pass,sealed);
});
test("explicit EHR disconnect (and legacy-only disconnect) overrides Cloud Run fallback",async()=>{
  await seed(C);await connect(C,"false");
  assert.equal((await clinicConfig(C)).clinicIsReporting,false);await assert.rejects(send(C,"live"),/disconnected/i);
  assert.match((await runCsmdDaily())[C],/^skipped:.*disconnected/i);
  await assert.rejects(post(C,"golive",{confirm:"LIVE",start:"2020-01-01"}),/reconnect/i);
  await store.commit([{coll:"csmdConnections",id:C,delete:true}]);
  assert.equal((await clinicConfig(C)).source,"cloud");
  await post(C,"disconnect");let cfg=await clinicConfig(C);
  assert.equal(cfg.source,"ehr");assert.equal(cfg.connectionEnabled,false);assert.equal(cfg.password,"");
  await assert.rejects(send(C,"test"),/disconnected/i);
  assert.match((await runCsmdDaily())[C],/^skipped:.*disconnected/i);
  assert.equal(n(scan),0);assert.equal(n(uploads),0);
});
test("missing, suspended and unconnected clinics cannot transmit or inherit another clinic's credentials",async()=>{
  assert.match((await runCsmdDaily())[C],/^skipped:.*not found/i);
  await seed(C,true,false,{access:{status:"Suspended"}});await connect(C);
  assert.match((await runCsmdDaily())[C],/^skipped:.*suspended/i);await assert.rejects(send(C,"live"),{status:403});
  await seed(OTHER);const cfg=await clinicConfig(OTHER);assert.equal(cfg.source,"none");assert.equal(cfg.user,"");assert.equal(cfg.password,"");assert.equal(cfg.hasPassword,false);
  await assert.rejects(send(OTHER,"test"),/isn't connected/i);assert.equal(n(uploads),0);
});
test("stale generic clinic saves cannot change CSMD state; server policy protects even overwritten mirror",async()=>{
  await seed(C);const old=JSON.parse((await store.get("records","clinics__"+C)).data);
  await assert.rejects(csmdReportApi({uid:"sub",kind:"staff",role:"Subadministrator",clinic:C},"POST","toggle",{clinic:C,expected:true,enabled:false}),{status:403});
  await setTools(C,false);let current=await store.get("records","clinics__"+C);
  assert.equal(JSON.parse(current.data).csmd.enabled,false);assert.equal((await store.get("csmdReportingPolicies",C)).enabled,"false");
  await assert.rejects(saveRecords(admin,{upserts:[{coll:"clinics",item:old}]}),/CSMD reporting is managed/);
  // Simulate a stale write already in flight before the toggle.
  await store.commit([row("clinics",old)]);
  assert.equal((await clinicConfig(C)).clinicIsReporting,false);
  await assert.rejects(send(C,"live"),/turned off/i);assert.equal(n(uploads),0);
  assert.equal((await store.query("records",[["coll","audit"],["clinic",C]])).length,1);
});
test("policy is re-read after SFTP key scan and before starting upload; aborted reports aren't logged as sent",async()=>{
  await seed(C,true,true);let originalGet=store.get,reads=0;
  store.get=async function(coll,id){if(coll==="csmdReportingPolicies"&&id===C&&++reads===5){await store.commit([{coll,id,fields:{clinic:C,enabled:"false"}}]);}return originalGet.call(this,coll,id)};
  try{await assert.rejects(send(C,"live"),/turned off/i);}finally{store.get=originalGet}
  assert.equal(n(scan),1);assert.equal(n(uploads),0);assert.equal((await logs(C)).length,0);
});

test("future cutover skips daily live zeros, manual and preview; no history is advanced",async()=>{
  await seed(C,true);
  process.env.CSMD_REPORT_START="2099-01-01";
  assert.match((await runCsmdDaily())[C],/skipped: reporting starts/);
  for(const action of ["send","preview"]){
    await assert.rejects(post(C,action,{mode:"live",to:"2020-01-03"}),/Reporting starts/);
    await assert.rejects(post(C,action,{mode:"live",to:"2020-02-31"}),/valid reporting end/);
  }
  assert.equal((await status(C)).canSendLive,false);
  assert.equal(n(uploads),0);
  assert.equal((await logs(C)).length,0);
});
test("December 31 reversed historical range cannot shift cutover; first eligible date works",async()=>{
  await seed(C,true);
  process.env.CSMD_REPORT_START="2020-01-01";
  await store.commit([{coll:"csmdSubmissions",id:"legacy",fields:{clinic:C,mode:"live",status:"Sent",from:"2020-01-01",to:"2019-12-30",items:"[]",at:"2019-12-31"}}]);
  const p=await post(C,"preview",{mode:"live",to:"2020-01-01"});
  assert.equal(p.from,"2020-01-01");assert.equal(p.to,p.from);
  assert.equal(n(uploads),0);
});
test("state verification requires matching production upload, administrator and unique reference",async()=>{
  await seed(C,true);
  await store.commit(["live","test"].map(mode=>({coll:"csmdSubmissions",id:mode,fields:{clinic:C,mode,status:"Sent",filename:mode+".dat",from:"2020-01-01",to:"2020-01-01",items:"[]",at:"2020-01-02"}})));
  const b={id:"live",filename:"live.dat",reference:"123456",confirm:true};
  const live=async()=> (await status(C)).logs.find(x=>x.mode==="live");
  assert.equal((await live()).receipt,null);
  await assert.rejects(post(C,"receipt",{...b,id:"test",filename:"test.dat"}),{status:409});
  await assert.rejects(post(C,"receipt",{...b,filename:"wrong.dat"}),{status:409});
  await assert.rejects(csmdReportApi({kind:"staff",role:"Subadministrator",clinic:C,uid:"sub"},"POST","receipt",{clinic:C,...b}),{status:403});
  await post(C,"receipt",b);
  assert.equal((await live()).receipt.reference,b.reference);
  await assert.rejects(post(C,"receipt",b),{status:409});
  assert.equal(n(uploads),0);
});
