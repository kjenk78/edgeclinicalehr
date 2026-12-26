import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {createRequire} from "node:module";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {store}=await import("../lib/store.mjs");
const {patientLettersApi,verificationRange,letterProviders,LETTER_SOURCE}=await import("../lib/patient-letters.mjs");
const {scanApi}=await import("../lib/scan.mjs");
const {loadDb,deletePatient}=await import("../lib/api.mjs");
const {PDFDocument}=createRequire(import.meta.url)("../lib/vendor/pdf-lib.min.cjs");
const record=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,rid:item.id,clinic:coll==="clinics"?item.id:item.clinic,patient:coll==="patients"?item.id:"",data:JSON.stringify(item)}});
const clinic={id:"mw",name:"MedWoRx Prescription Weight Loss",address:"1 Example Street, TN",phone:"555-0100",scheduling:{timezone:"America/Chicago",providers:[{name:"Avery Example, DNP, FNP-C",active:true},{name:"Old Provider, NP",active:false},{name:"Gone Provider, NP",active:true}]}};
const SIGNER="Avery Example, DNP, FNP-C";
const patient={id:"p1",clinic:"mw",name:"Fictional Patient",portalAccess:{status:"Enabled"},medications:[],docs:[]};
const admin={uid:"owner",kind:"admin",role:"Administrator",email:"admin@example.invalid"};
const front={uid:"desk",kind:"staff",role:"Front desk",name:"Fictional Desk",clinic:"mw",recordId:"desk-staff"};
const portal={uid:"patient",kind:"patient",role:"Patient",clinic:"mw",recordId:"p1"};
const now=new Date("2026-05-31T15:00:00Z");
const q=(fields={})=>new URLSearchParams({clinic:"mw",patient:"p1",...fields});
const body=(fields={})=>({id:crypto.randomUUID(),clinic:"mw",patient:"p1",verified:true,signer:SIGNER,rangeStart:"2026-02-28",rangeEnd:"2026-05-31",...fields});
const run=(who,action,b=null,query=q())=>patientLettersApi(who,b?"POST":"GET",action,query,b,now);
await store.commit([record("clinics",clinic),record("clinics",{id:"other",name:"Other Practice"}),record("clinics",{id:"mw2",name:"Medworx Second Clinic"}),record("clinics",{id:"mws",name:"Medworx Suspended",access:{status:"Suspended"}}),record("patients",patient),record("patients",{...patient,id:"p2",name:"Other patient"}),record("patients",{...patient,id:"p3",clinic:"other"}),record("patients",{...patient,id:"p4",clinic:"mw2"}),record("patients",{...patient,id:"p5",clinic:"mws"}),record("patients",{...patient,id:"p6",portalAccess:{status:"Disabled"}}),record("staff",{id:"desk-staff",clinic:"mw",role:"Front desk",access:{status:"Active",viewGrants:["clinicalchart"]}})]);
test("calendar-month confirmation is inclusive, month-end clamped and clinic-local",()=>{
  assert.deepEqual(verificationRange(now,clinic),{start:"2026-02-28",today:"2026-05-31"});
  assert.deepEqual(verificationRange(new Date("2026-06-01T02:00:00Z"),clinic),{start:"2026-02-28",today:"2026-05-31"});
});
test("yes is mandatory, stale ranges and dates outside three months fail without creating files",async()=>{
  for(const bad of [{verified:false},{verified:"yes"},{verified:undefined},{rangeStart:"2026-03-01"},{rangeEnd:"2026-06-01"},{prescriptionDate:"2026-02-27"},{prescriptionDate:"2026-06-01"},{prescriptionDate:"2026-02-30"}]){
    const b=body(bad);await assert.rejects(run(front,"generate",b),e=>[400,409].includes(e.status));
    assert.equal(await store.get("scanIndex",b.id),null);assert.equal(await store.get("scanFiles",b.id),null);
  }
});
test("front desk can issue with auto-populated official chart name, chosen signer, immutable PDF and issuer audit",async()=>{
  const b=body({prescriptionDate:"2026-02-28",name:"Injected Patient"});
  const before=await store.get("records","patients__p1");
  const r=await run(front,"generate",b), pdf=Buffer.from(r.data,"base64");
  assert.equal(r.doc.by,"Fictional Desk");assert.equal(r.doc.released,false);
  assert.equal((await PDFDocument.load(pdf)).getPageCount(),1);
  const row=await store.get("scanIndex",b.id),audit=JSON.parse((await store.get("records","audit__letter-"+b.id)).data);
  assert.equal(row.source,LETTER_SOURCE);assert.equal(row.signer,SIGNER);assert.equal(row.actor,front.uid);
  assert.equal(row.patient,"p1");assert.equal(audit.issuer,"Fictional Desk");assert.equal(audit.actor,front.uid);
  assert.deepEqual(audit.verification,{attested:true,start:"2026-02-28",end:"2026-05-31",prescriptionDate:"2026-02-28"});
  assert.deepEqual(await store.get("records","patients__p1"),before);
  const again=await run(front,"generate",b);assert.equal(again.alreadySaved,true);assert.equal(again.data,r.data);
  const list=await run(front,"list");assert.ok(list.docs.some(d=>d.id===b.id));
  const saved=await run(front,"file",null,q({id:b.id}));assert.equal(saved.data,r.data);
  assert.ok((await scanApi(front,"GET","list",q(),null)).docs.some(d=>d.id===b.id));
  assert.equal((await run(portal,"list")).docs.length,0);
  await assert.rejects(run(portal,"file",null,q({id:b.id})),{status:404});
  const projected=(await loadDb(front)).patients.find(p=>p.id==="p1");assert.ok(!projected.docs?.some(d=>d.data));
});
test("every supported staff role can issue; unrelated clinic and patient access are blocked",async()=>{
  for(const role of ["Clinician","Supervisor","General supervisor","Nurse","Subadministrator","Billing"]){
    const r=await run({...front,uid:role,role},"generate",body({prescriptionDate:"2026-05-31"}));assert.ok(r.data);
  }
  await assert.rejects(run({...front,role:"Unknown"},"generate",body()),{status:403});
  await assert.rejects(run(front,"generate",body({clinic:"mw2",patient:"p4"})),{status:403});
  await assert.rejects(run(front,"generate",body({patient:"p4"})),{status:404});
  await assert.rejects(run(admin,"generate",body({clinic:"other",patient:"p3"})),{status:403});
  await assert.rejects(run(admin,"generate",body({clinic:"mws",patient:"p5"})),{status:403});
  await assert.rejects(run(portal,"generate",body()),{status:403});
  await assert.rejects(run(portal,"list",null,q({patient:"p2"})),{status:403});
});
test("portal only sees its explicitly released letters, not other charts or staff audit information",async()=>{
  const b=body({release:true}),r=await run(front,"generate",b);
  assert.equal(r.doc.released,true);
  const found=(await run(portal,"list")).docs;assert.deepEqual(found.map(x=>x.id),[b.id]);assert.equal(found[0].by,undefined);
  assert.equal((await run(portal,"file",null,q({id:b.id}))).data,r.data);
  await assert.rejects(run({...portal,recordId:"p2"},"file",null,q({patient:"p2",id:b.id})),{status:404});
  await assert.rejects(run(front,"generate",body({patient:"p6",release:true})),{status:409});
  await assert.rejects(run(front,"file",null,q({patient:"p2",id:b.id})),{status:404});
  // Standard scan deletion is restricted to administrators and revokes access.
  await assert.rejects(scanApi(front,"POST","delete",q(),{clinic:"mw",patient:"p1",id:b.id,reason:"Wrong letter"}),{status:403});
  await scanApi(admin,"POST","delete",q(),{clinic:"mw",patient:"p1",id:b.id,reason:"Wrong letter"});
  await assert.rejects(run(portal,"file",null,q({id:b.id})),{status:404});
});
test("practice backup includes the PDF, restores it as a letter without auto-releasing, and removes it with chart deletion",async()=>{
  const b=body({patient:"p2"}),r=await run(front,"generate",b);
  const exported=(await scanApi(admin,"GET","export",new URLSearchParams({clinic:"mw"}),null)).docs.find(d=>d.id===b.id);
  assert.equal(exported.data,r.data);assert.equal(exported.source,LETTER_SOURCE);
  const restoreId=crypto.randomUUID();
  await scanApi(admin,"POST","restore",q(),{doc:{...exported,id:restoreId}});
  assert.equal((await store.get("scanIndex",restoreId)).source,LETTER_SOURCE);
  assert.ok((await run(front,"list",null,q({patient:"p2"}))).docs.some(d=>d.id===restoreId));
  await deletePatient(admin,{patientId:"p2",confirmName:"Other patient",reason:"Fictional test chart"});
  assert.equal(await store.get("scanIndex",b.id),null);assert.equal(await store.get("scanFiles",b.id),null);
  assert.equal(await store.get("scanIndex",restoreId),null);
});
test("the signature is chosen from the clinic's active providers only",async()=>{
  const st=(id,name,role,x={})=>record("staff",{id,clinic:"mw",name,role,access:{status:"Active"},...x});
  await store.commit([st("d1","Blake Sample, MD","Supervisor"),st("d2","avery example, DNP, FNP-C","Clinician"),st("d3","Gone Provider, NP","Clinician",{access:{status:"Suspended"}}),st("d4","Desk Person","Front desk"),st("d5","Sub Provider, NP","Subadministrator",{isProvider:true}),st("d6","Sub Manager","Subadministrator")]);
  assert.deepEqual(await letterProviders(clinic),[SIGNER,"Blake Sample, MD","Sub Provider, NP"]);assert.deepEqual((await run(front,"status")).providers.length,3);
  for(const signer of [undefined,"","Injected clinician","Old Provider, NP","Gone Provider, NP","Desk Person","Sub Manager",["Blake Sample, MD"]]){const b=body({signer});await assert.rejects(run(front,"generate",b),{status:400});assert.equal(await store.get("scanIndex",b.id),null)}
  const b=body({signer:"Blake Sample, MD"});await run(front,"generate",b);assert.equal((await store.get("scanIndex",b.id)).signer,"Blake Sample, MD");
  const log=JSON.parse((await store.get("records","audit__letter-"+b.id)).data);assert.equal(log.signer,"Blake Sample, MD");assert.equal(log.issuer,"Fictional Desk");assert.match(log.msg,/signature of Blake Sample, MD/);
  await assert.rejects(run(front,"generate",{...b,signer:SIGNER}),{status:409},"a saved letter can't change provider");
});
