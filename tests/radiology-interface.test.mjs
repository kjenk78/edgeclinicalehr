import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {buildRadiologyTestOrder,parseRadiologyTestAck,radiologyTestReportCandidate,fictionalRadiologyFixtures,runRadiologySyntheticExchange} from "../lib/radiology-interface.mjs";
import {radiologyWorkspace} from "../lib/radiology-workspace.mjs";
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock"});
const {store}=await import("../lib/store.mjs"),{radiologySetupApi}=await import("../lib/radiology-setup.mjs"),{loadDb}=await import("../lib/api.mjs");
const admin={uid:"owner",kind:"admin",role:"Administrator"},sub={uid:"sub",kind:"staff",role:"Subadministrator",clinic:"rad-a"};
const clinic=(id,status)=>({coll:"records",id:"clinics__"+id,fields:{coll:"clinics",clinic:id,rid:id,patient:"",data:JSON.stringify({id,name:"Synthetic "+id,access:{status}})}});
await store.commit([clinic("rad-a","Active"),clinic("rad-b","Active"),clinic("rad-c","Suspended"),clinic("rad-d","Active")]);
const get=(c="rad-a",me=admin)=>radiologySetupApi(me,"GET","setup",new URLSearchParams({clinic:c}),null);
const save=(body,me=admin)=>radiologySetupApi(me,"POST","setup",null,body);
const testRun=(body,me=admin)=>radiologySetupApi(me,"POST","test",null,body);
const blank={accountId:"",vendorId:"",sendingApplication:"",sendingFacility:"",receivingApplication:"",receivingFacility:"",stage:"Not requested",otherName:""};
const profile={...blank,clinic:"rad-a",expected:"",vendor:"premier-intelerad",enabled:true,accountId:"FAKE-RAD-01",stage:"Request submitted",sendingApplication:"EDGE",sendingFacility:"SITE-A",receivingApplication:"RIS",receivingFacility:"VENDOR"};
test("clinic configuration is isolated, auditable, toggleable and never live",async()=>{
 assert.equal((await get()).enabled,false);assert.equal((await get()).liveConnectionAvailable,false);
 for(const user of [sub,{kind:"staff",role:"Administrator",uid:"x"},{kind:"admin",role:"Billing",uid:"x"},{kind:"patient",uid:"p"},null]){
  await assert.rejects(get("rad-a",user),{status:403});
  await assert.rejects(save(profile,user),{status:403});
  await assert.rejects(testRun({clinic:"rad-a"},user),{status:403});
 }
 await assert.rejects(get("rad-c"),{status:403});
 await assert.rejects(get("nonexistent"),{status:404});
 await assert.rejects(save({...profile,endpoint:"https://not-allowed.example"}),{status:400});
 await assert.rejects(save({...profile,enabled:"true"}),{status:400});
 await assert.rejects(save({...profile,clientSecret:"not-a-secret"}),{status:400});
 await assert.rejects(save({...profile,vendor:"unknown"}),{status:400});
 await assert.rejects(testRun({clinic:"rad-a"}),{status:409});
 const saved=await save(profile);
 assert.equal(saved.vendor,"premier-intelerad");assert.equal(saved.accountId,"FAKE-RAD-01");assert.equal(saved.enabled,true);
 assert.equal(saved.liveConnectionAvailable,false);assert.ok(saved.version);
 assert.equal((await get("rad-b")).accountId,"");assert.equal((await get("rad-b")).enabled,false);
 assert.equal(JSON.stringify(await loadDb(admin)).includes("FAKE-RAD-01"),false);
 await assert.rejects(save(profile),{status:409});
 await assert.rejects(testRun({clinic:"rad-a",hl7:"not permitted"}),{status:400});
 const run=await testRun({clinic:"rad-a"});assert.equal(run.passed,true);assert.equal(run.transmitted,false);assert.equal(run.attachedToChart,false);
 const second=await save({...profile,clinic:"rad-b",vendor:"radnet-deephealth",accountId:"FAKE-RAD-02"});
 assert.notEqual(second.secretRef,saved.secretRef);assert.equal((await get()).vendor,"premier-intelerad");
 const off=await save({...profile,expected:saved.version,enabled:false});
 assert.equal(off.enabled,false);assert.equal(off.accountId,profile.accountId);assert.equal(off.liveConnectionAvailable,false);
 await assert.rejects(testRun({clinic:"rad-a"}),{status:409});
 await assert.rejects(save({...profile,expected:off.version,vendor:"radnet-deephealth"}),{status:400});
 const switched=await save({...blank,clinic:"rad-a",expected:off.version,vendor:"radnet-deephealth",enabled:false});
 assert.equal(switched.accountId,"");assert.equal(switched.stage,"Not requested");assert.notEqual(switched.secretRef,saved.secretRef);
 assert.equal((await store.query("radiologySetupAudit",[["clinic","rad-a"]])).length,3);
 const other=await save({...blank,clinic:"rad-a",expected:switched.version,vendor:"other-hl7",otherName:"Synthetic Radiology",enabled:false});
 assert.equal(other.otherName,"Synthetic Radiology");
 await assert.rejects(save({...blank,clinic:"rad-a",expected:other.version,vendor:"other-hl7",otherName:"",enabled:false}),{status:400});
});
test("concurrent first writes do not overwrite one another",async()=>{
 const body={...blank,clinic:"rad-d",expected:"",vendor:"premier-intelerad",enabled:false};
 const settled=await Promise.allSettled([save(body),save({...body,vendor:"radnet-deephealth"})]);
 assert.equal(settled.filter(x=>x.status==="fulfilled").length,1);
 assert.equal(settled.find(x=>x.status==="rejected").reason.status,409);
 assert.equal((await store.query("radiologySetupAudit",[["clinic","rad-d"]])).length,1);
});
test("synthetic order and ACK: stable placer, escaped text, wrong site/control rejected",()=>{
 const {input,ack}=fictionalRadiologyFixtures();
 const order=buildRadiologyTestOrder({...input,patient:{...input.patient,first:"Fake|^~&\\Patient"}});
 assert.ok(order.startsWith("MSH|^~\\&|EDGE-TEST|CLINIC-TEST|RIS-TEST|VENDOR-TEST"));
 assert.ok(order.includes("Fake\\F\\\\S\\\\R\\\\T\\\\E\\Patient"));assert.ok(order.includes("ORC|NW|TEST-ORDER-1^CLINIC-TEST"));
 assert.throws(()=>buildRadiologyTestOrder({...input,fictionalConfirmed:false}));
 assert.throws(()=>buildRadiologyTestOrder({...input,patient:{...input.patient,first:"Fake\rMSH"}}));
 assert.throws(()=>buildRadiologyTestOrder({...input,at:"20260230120000"}));
 assert.equal(parseRadiologyTestAck(ack("AA"),input).accepted,true);
 assert.equal(parseRadiologyTestAck(ack("AE"),input).accepted,false);
 assert.equal(parseRadiologyTestAck(ack("AR"),input).needsReview,true);
 assert.equal(parseRadiologyTestAck(ack("AA").replace("MSA|AA|TEST-MSG-1","MSA|AA|WRONG"),input).accepted,false);
 assert.throws(()=>parseRadiologyTestAck(ack("AA").replace("VENDOR-TEST","OTHER-SITE"),input));
 assert.throws(()=>parseRadiologyTestAck(ack("AA").replace("|T|2.5.1","|P|2.5.1"),input));
});
test("ORU preliminary/final/corrected reports and ambiguous identity, duplicate, malformed reference",()=>{
 const {input,report}=fictionalRadiologyFixtures();
 const r=radiologyTestReportCandidate(report({text:"Fictional | ^ report"}),input);
 assert.equal(r.matched,true);assert.equal(r.report[0].text,"Fictional | ^ report");assert.equal(r.reportStatus,"F");assert.equal(r.reviewRequired,true);assert.equal(r.attachedToChart,false);assert.match(r.studyUid,/^1\.2\./);
 const p=radiologyTestReportCandidate(report({status:"P"}),input);assert.equal(p.matched,true);assert.match(p.orderState,/Preliminary/);
 const c=radiologyTestReportCandidate(report({status:"C",flag:"HH",control:"NEW-RESULT"}),input);assert.equal(c.matched,true);assert.equal(c.critical,true);assert.notEqual(c.revisionKey,p.revisionKey);
 for(const msg of [report({patient:{...input.patient,id:"wrong"}}),report({patient:{...input.patient,dob:"19800102"}}),report({provider:{npi:"1111111113"}}),report({exam:{code:"WRONG",name:"Other"}}),report({orderId:"WRONG"}),report({studyUid:"https://example.invalid/phi"}),report().replace("VENDOR-TEST","WRONG-SITE"),report().replace("|T|2.5.1","|P|2.5.1"),report()+report(),report().replace("|TX|","|ED|"),report().replace("|TX|","|TX|").replace("Synthetic report only; no clinical finding.","malformed\\XAB\\")]){
  const candidate=radiologyTestReportCandidate(msg,input);assert.equal(candidate.quarantined,true);assert.equal(candidate.attachedToChart,false);assert.equal("report" in candidate,false);
 }
 assert.equal(radiologyTestReportCandidate(report(),input,{seenMessageControls:["TEST-RESULT-1"]}).quarantined,true);
 assert.equal(runRadiologySyntheticExchange().passed,true);
});
test("real workspace transform adds one admin-only button without changing Labcorp",()=>{
 const source=readFileSync(new URL("../dist/workspace.html",import.meta.url),"utf8");
 const transformed=radiologyWorkspace(source);
 assert.equal(transformed.split("data-radiology-setup").length,2);
 assert.match(transformed,/i\.id==="rad"&&window\.EDGE_REAL\?\.me\?\.kind==="admin"&&orgAdmin\(\)/);
 assert.equal(transformed.split("data-labcorp-setup").length,source.split("data-labcorp-setup").length);
 assert.equal(radiologyWorkspace(transformed),transformed);
 assert.throws(()=>radiologyWorkspace("<html></html>"));
});
