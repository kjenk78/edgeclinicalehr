import { test } from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";
process.env.EDGE_AUTH="mock";
const { store }=await import("../lib/store.mjs");
const { clearinghouseWorkspaceApi:api }=await import("../lib/clearinghouse-workspace-api.mjs");
const { insuranceSettingsApi }=await import("../lib/insurance-settings.mjs");
const { simulateWorkflow,prepareWorksheet }=await import("../lib/clearinghouse-workflow.mjs");
const owner={uid:"owner",kind:"admin",role:"Administrator"};
const staff={uid:"bill",kind:"staff",role:"Billing",clinic:"A"};
const other={uid:"other",kind:"staff",role:"Billing",clinic:"B"};
const patient={uid:"p",kind:"patient",role:"Patient",clinic:"A"};
const addr={line1:"123 Fictional Rd",city:"Test City",state:"TN",zip:"37201-0000"};
const c="A";
const p={id:"P",clinic:c,name:"Fictional Patient",firstName:"Fictional",lastName:"Patient",sexAtBirth:"Female",dob:"1980-01-01",ins:"Fictional Plan",addr,registration:{primary:{coverage:"Insurance",payer:"Fictional Plan",member:"TEST",relationship:"Self"},secondary:{}}};
const n={id:"N",clinic:c,patient:p.id,status:"Signed",providerSignature:{name:"Fictional Provider",at:"2026-01-01T12:00:00Z"},signedBody:{date:"2026-01-01",cpt:"99213",dx:[["F41.1","Test"]]}};
const bp={id:"BP",clinic:c,legalName:"Fictional Clinic",npi:"1234567890",taxId:"12-3456789",taxIdType:"EIN",taxonomy:"363LF0000X",addr,submitterId:"TEST-S",receiverId:"TEST-R",entity:"Organization",providers:{PR:{taxonomy:"363LF0000X"}}};
const pr={id:"PR",clinic:c,provider:"Fictional Provider",npi:"0987654321",active:true};
const py={id:"PY",clinic:c,name:"Fictional Plan",active:true,payerIdP:"TEST",payerIdI:"INST-TEST",filing:"CI",edi:"Approved"};
const w={id:"W",clinic:c,patient:p.id,note:n.id,date:"2026-01-01",status:"Ready",ins:py.name,payerRef:py.id,member:"TEST",provider:pr.provider,cpt:"99213",dx:"F41.1",pos:"11",charge:100,units:1,revCode:"0510",tob:"0131"};
const row=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,clinic:x.clinic||x.id,patient:x.patient||"",data:JSON.stringify(x)}});
await store.commit([
 row("clinics",{id:c,name:"Fictional Clinic"}),row("clinics",{id:"B",name:"Other Clinic"}),row("clinics",{id:"S",name:"Suspended",access:{status:"Suspended"}}),
 row("patients",p),row("notes",n),row("claims",w),row("payers",py),row("billingProfiles",bp),row("providerCredentials",pr)
]);
const post=(action,data={},me=owner,clinic=c)=>api(me,"POST",action,null,{clinic,...data});
const get=(me=owner,clinic=c)=>api(me,"GET","overview",new URLSearchParams({clinic}),null);
const choose=vendor=>insuranceSettingsApi(owner,"POST",null,{clinic:c,vendor});
const route=(transaction="837P",externalPayerId="TEST",enrollment="Approved")=>post("route",{payer:py.id,transaction,externalPayerId,enrollment});
const request={worksheet:w.id,kind:"professional"};
test("reject patients, unauthorized staff, cross-clinic and suspended access",async()=>{
 await assert.rejects(get(patient),/requires billing/);
 await assert.rejects(get({...staff,role:"Nurse"}),/requires billing/);
 await assert.rejects(get(other),/not found/);
 await assert.rejects(get(owner,"S"),/suspended/);
 await assert.rejects(post("onboarding",{transport:"api",accountStage:"Not started"},staff),/administrator/);
 await assert.rejects(post("live",{activate:true}),/Unknown/);
});
test("clinic-scoped onboarding and vendor-specific transaction routing",async()=>{
 assert.equal((await get()).config.vendor,null);
 await choose("inovalon");
 await assert.rejects(post("onboarding",{transport:"api",accountStage:"Not started",password:"secret"}),/fields/);
 await assert.rejects(post("onboarding",{transport:"sftp",accountStage:"Not started"}),/Invalid/);
 await post("onboarding",{transport:"api",accountStage:"Account requested"});
 await route();
 await route("835","TEST-ERA","Pending");
 const r=await get(staff);
 assert.equal(r.config.vendor,"inovalon");assert.equal(r.config.transport,"api");
 assert.equal(r.checklist.billingNpi,true);assert.equal(r.routes.length,2);
 assert.equal(r.externalConnection,false);assert.equal(r.liveActivationAvailable,false);
 assert.equal((await get(other,"B")).routes.length,0);
 await assert.rejects(post("route",{payer:py.id,transaction:"837P",externalPayerId:"TEST",enrollment:"Approved"},staff),/administrator/);
 await choose("availity");assert.equal((await get()).routes.length,0);
 await post("onboarding",{transport:"sftp",accountStage:"Not started"});
 await route("837P","AVA-TEST","Pending");
 assert.equal((await get()).routes[0].externalPayerId,"AVA-TEST");
 await choose("inovalon");assert.equal((await get()).routes.length,2);
 assert.equal((await get()).config.transport,"api");
});
test("source preflight, immutable duplicate-protected hold and no billing mutation",async()=>{
 const before=await store.get("records","claims__W");
 const result=await post("preview",request,staff);assert.deepEqual(result.missing,[]);assert.equal(result.preparationReady,true);assert.equal(result.transmittable,false);
 assert.equal(JSON.stringify(result).includes("Fictional Patient"),false);
 await assert.rejects(post("preview",{...request,patient:p}),/fields/);
 await assert.rejects(post("preview",request,other),/not found/);
 const holds=await Promise.allSettled([post("hold",request,staff),post("hold",request,staff)]);
 assert.equal(holds.filter(x=>x.status==="fulfilled").length,1);assert.equal(holds.filter(x=>x.status==="rejected").length,1);
 assert.equal((await get()).holdCount,1);assert.equal((await get()).actualInsuranceReceivables,null);
 assert.equal((await post("preview",request)).alreadyHeld,true);
 assert.deepEqual(await store.get("records","claims__W"),before);
 assert.equal((await store.query("records",[["coll","patientPayments"]])).length,0);
 assert.equal((await store.query("clearinghouseLocalAudit",[["clinic","A"]])).filter(x=>x.event==="Local claim held").length,1);
 // A changed worksheet is visible, but cannot create another hold.
 await store.commit([row("claims",{...w,charge:120})]);
 assert.equal((await post("preview",request)).changedSinceHold,true);
 await assert.rejects(post("hold",request),/already held/);
 await store.commit([row("claims",w)]);
});
test("institutional route independent; draft claims and cash-pay cannot be held",async()=>{
 let r=await post("preview",{...request,kind:"institutional"});assert.equal(r.preparationReady,false);assert.ok(r.missing.some(x=>x.includes("patient status")));
 await route("837I","INST-TEST");
 r=await post("preview",{...request,kind:"institutional",patientStatus:"01"});assert.deepEqual(r.missing,[]);
 await assert.rejects(post("hold",{...request,kind:"institutional",patientStatus:"01"}),/already held/);
 await store.commit([row("claims",{...w,ins:"Self pay"})]);assert.equal((await post("preview",request)).preparationReady,false);
 await store.commit([row("claims",{...w,status:"Draft"})]);assert.equal((await post("preview",request)).preparationReady,false);
 await store.commit([row("claims",w),row("notes",{...n,status:"Pending review"})]);assert.equal((await post("preview",request)).preparationReady,false);
 await store.commit([row("notes",n)]);
});
test("invalid amounts, multiple diagnosis pointers, payer mismatch, and unsafe source changes blocked",()=>{
 const input={clinic:c,worksheet:w,patient:p,note:n,billing:bp,payer:py,credential:pr,route:{clinic:c,vendor:"inovalon",payer:py.id,transaction:"837P",externalPayerId:"TEST",enrollment:"Approved"},config:{vendor:"inovalon",transport:"api"},kind:"professional"};
 assert.equal(prepareWorksheet(input).summary.preparationReady,true);
 for(const change of [{charge:-1},{charge:"1.111"},{dx:"F41.1;Z00.00"},{member:"OTHER"},{ins:"Self pay"},{resubCode:"7"},{note:"WRONG"}]){
  assert.equal(prepareWorksheet({...input,worksheet:{...w,...change}}).summary.preparationReady,false);
 }
 assert.equal(prepareWorksheet({...input,patient:{...p,clinic:"B"}}).summary.preparationReady,false);
 assert.equal(prepareWorksheet({...input,route:{...input.route,enrollment:"Pending"}}).summary.preparationReady,false);
});
test("fictional scenarios never call network or write ledger, duplicate or adjustment held",async()=>{
 const before=await store.query("clearinghouseLocalHolds",[]);
 const paid=await post("simulate",{scenario:"paid"},staff);assert.equal(paid.paymentCandidate,true);
 for(const scenario of ["rejected","denied","timeout","duplicate","adjustment"]){
  const r=simulateWorkflow("availity",scenario);assert.equal(r.actualClaimSent,false);assert.equal(r.actualPaymentPosted,false);assert.equal(r.paymentCandidate,false);assert.equal(r.reviewRequired,true);
 }
 await assert.rejects(post("simulate",{scenario:"paid",patient:p}),/fields/);
 assert.deepEqual(await store.query("clearinghouseLocalHolds",[]),before);
});

test("Claim.MD is a separate clinic connection with nonsecret onboarding and no live activation",async()=>{
 const before=(await get()).holdCount;
 await choose("claimmd");
 let r=await get();
 assert.equal(r.config.vendor,"claimmd");assert.deepEqual(r.transports,["api","sftp","manual"]);assert.equal(r.routes.length,0);
 assert.equal(r.claimmdSetup.confirmedCount,0);
 assert.equal(r.externalConnection,false);assert.equal(r.liveActivationAvailable,false);
 await assert.rejects(post("claimmd-setup",{confirmed:["practiceAccount"],apiKey:"secret"}),/fields/);
 await assert.rejects(post("claimmd-setup",{confirmed:["practiceAccount"]},staff),/administrator/);
 await assert.rejects(post("claimmd-setup",{confirmed:["unknown"]}),/Invalid/);
 await post("claimmd-setup",{confirmed:["practiceAccount","agreement"]});
 await post("onboarding",{transport:"api",accountStage:"Account requested"});
 await route("837P","CMD-TEST","Approved");
 await route("835","CMD-ERA","Pending");
 r=await get(staff);assert.equal(r.claimmdSetup.confirmedCount,2);
 assert.equal(r.routes.length,2);assert.ok(r.routes.every(x=>x.externalPayerId.startsWith("CMD-")));
 assert.equal(r.holdCount,before);assert.equal((await post("simulate",{scenario:"paid"})).actualPaymentPosted,false);
 const check=await post("preview",request);assert.equal(check.preparationReady,true);assert.equal(check.transmittable,false);
 await assert.rejects(post("hold",request),/already held/);
 await assert.rejects(get(other),/not found/);
 await choose("availity");assert.equal((await get()).claimmdSetup,null);assert.equal((await get()).routes[0].externalPayerId,"AVA-TEST");
 await choose("claimmd");assert.equal((await get()).claimmdSetup.confirmedCount,2);
});

test("Claim.MD external smoke operations are admin-only and reject arbitrary payloads",async()=>{
 let called=0;
 const demo={config:()=>({enabled:true,configured:true,available:true}),run:async(clinic,scenario)=>{called++;assert.equal(clinic,"A");assert.equal(scenario,"eligibility");return {scenario,passed:true,count:1,actualClaimSent:false,actualPaymentPosted:false};}};
 const send=(me,body)=>api(me,"POST","claimmd-demo",null,{clinic:"A",...body},undefined,demo);
 await assert.rejects(send(staff,{scenario:"eligibility"}),/administrator/);
 await assert.rejects(send(owner,{scenario:"eligibility",patient:"P"}),/fields/);
 await assert.rejects(send(owner,{scenario:"upload"}),/allowlisted/);
 assert.equal(called,0);
 const result=await send(owner,{scenario:"eligibility"});assert.equal(result.passed,true);assert.equal(called,1);
 assert.equal(result.actualPaymentPosted,false);
});
