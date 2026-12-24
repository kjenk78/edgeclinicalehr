import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash, randomBytes} from "node:crypto";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {createServer} from "node:net";
import { previewPatientLogicalId } from "../lib/interoperability-preview.mjs";

const FHIR="/api/interoperability/fhir", SMART="/api/interoperability/smart-preview";
const client="edge-local-test", redirect="http://127.0.0.1:24681/callback";
const verifier=randomBytes(48).toString("base64url");
const challenge=createHash("sha256").update(verifier).digest("base64url");
const staffEmail="phase2-clinician@example.invalid", ownerEmail="phase2-owner@example.invalid";
const headers=email=>({Authorization:"Bearer mock:"+email,"Content-Type":"application/json"});
const owner=headers(ownerEmail), staff=headers(staffEmail);
const json=(url,h,b)=>fetch(url,{method:"POST",headers:h,body:JSON.stringify(b)});
const form=(url,b)=>fetch(url,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(b)});
const bearer=token=>({Authorization:"Bearer "+token});
async function local(t,flag="true"){
  const listener=createServer();listener.listen(0,"127.0.0.1");await once(listener,"listening");
  const port=listener.address().port;await new Promise(r=>listener.close(r));
  const base="http://127.0.0.1:"+port;
  const child=spawn(process.execPath,["server.mjs"],{env:{...process.env,PORT:String(port),OWNER_EMAIL:ownerEmail,
    EDGE_STORE:"memory",EDGE_AUTH:"mock",EDGE_INTEROP_PREVIEW:"true",EDGE_INTEROP_FHIR:flag,
    EDGE_INTEROP_TEST_ORIGIN:base, EDGE_INTEROP_TEST_CLIENT_ID:client, EDGE_INTEROP_TEST_REDIRECT_URI:redirect},stdio:["ignore","pipe","pipe"]});
  let errors="";child.stderr.on("data",d=>errors+=d);child.stdout.on("data",()=>{});t.after(()=>child.kill());
  for(let i=0;i<100;i++){try{if((await fetch(base+"/health")).ok)return base;}catch{}if(child.exitCode!==null)break;await new Promise(r=>setTimeout(r,40));}
  throw Error("Test server failed: "+errors);
}
async function seed(base){
  const res=await fetch(base+"/api/session",{headers:owner});assert.equal(res.status,200);
  const clinic=(await res.json()).db.clinics[0].id, foreign="phase2-foreign-clinic";
  const chart=(id,clinic,name)=>({id,clinic,name,dob:"1990-01-02",mrn:"MRN-"+id,dx:[["I10","Hypertension"]],vitalsLog:[
    {id:"v1",date:"2026-12-01",values:{pulse:72,weight:160,sbp:120,dbp:80}},
    {id:"v2",date:"2026-12-02",values:{pulse:74,height:66,bmi:25.8}}
  ]});
  const person={id:"phase2-staff",clinic,name:"Fictional clinician",role:"Clinician",access:{status:"Active",grants:[]}};
  const records=[
    {coll:"clinics",item:{id:foreign,name:"Fictional foreign clinic",access:{status:"Active"}}},
    {coll:"patients",item:chart("phase2-patient",clinic,"Fictional Primary")},
    {coll:"patients",item:chart("phase2-other",clinic,"OTHER SAME CLINIC")},
    {coll:"patients",item:chart("phase2-foreign",foreign,"FOREIGN CLINIC")},
    {coll:"staff",item:person},
    {coll:"staff",item:{id:"phase2-billing",clinic,name:"Fictional billing",role:"Billing",access:{status:"Active",grants:[]}}},
    {coll:"orders",item:{id:"phase2-order",clinic,patient:"phase2-patient",test:"Fictional test",status:"Reviewed",results:[{id:"r1",items:[{test:"Fictional analyte",value:"5",units:"reported units"}]}]}},
    {coll:"rxOrders",item:{id:"phase2-rx",clinic,patient:"phase2-patient",name:"Fictional medication",status:"Draft"}}
  ];
  const r=await json(base+"/api/records",owner,{upserts:records});assert.equal(r.status,200,await r.text());
  for(const [id,email] of [[person.id,staffEmail],["phase2-billing","phase2-billing@example.invalid"]]){
    const a=await json(base+"/api/invite",owner,{kind:"staff",email,recordId:id});assert.equal(a.status,200,await a.text());
  }
  return {clinic,foreign,person};
}
const authBody=(base,opts={})=>({response_type:"code",client_id:client,redirect_uri:redirect,aud:base+FHIR,
  scope:"launch/patient patient/Patient.rs patient/Observation.rs patient/Condition.rs",state:"state-fictional-12345",
  code_challenge:challenge,code_challenge_method:"S256",patientId:"phase2-patient",consent:true,...opts});
async function authorize(base,opts={},h=staff){const r=await json(base+SMART+"/authorize",h,authBody(base,opts));assert.equal(r.status,200,await r.clone().text());return r.json();}
const tokenBody=(code,opts={})=>({grant_type:"authorization_code",client_id:client,redirect_uri:redirect,code,code_verifier:verifier,...opts});
async function exchange(base,code){const r=await form(base+SMART+"/token",tokenBody(code));assert.equal(r.status,200,await r.clone().text());return r.json();}
async function grant(base,opts={}){const a=await authorize(base,opts);return exchange(base,a.code);}
const get=(base,path,token)=>fetch(base+FHIR+path,{headers:bearer(token)});
async function expectOutcome(r,status){assert.equal(r.status,status,await r.clone().text());const body=await r.json();assert.equal(body.resourceType,"OperationOutcome");assert.equal(r.headers.get("cache-control"),"no-store");return body;}

test("disabled route fails closed, including metadata and token exchange",async t=>{
  const base=await local(t,"false");
  assert.equal((await fetch(base+FHIR+"/metadata")).status,404);
  assert.equal((await form(base+SMART+"/token",tokenBody("fake"))).status,404);
});

test("synthetic FHIR capability, registered client and PKCE, single-use authorization code",async t=>{
  const base=await local(t);const ctx=await seed(base);
  const meta=await fetch(base+FHIR+"/metadata");assert.equal(meta.status,200);assert.match(meta.headers.get("content-type"),/^application\/fhir\+json/);
  const cap=await meta.json();assert.equal(cap.fhirVersion,"4.0.1");assert.equal(cap.experimental,true);assert.equal(cap.rest[0].security,undefined);
  assert.equal((await fetch(base+FHIR+"/.well-known/smart-configuration")).status,404);
  assert.equal((await fetch(base+FHIR+"/metadata",{headers:{"x-forwarded-for":"127.0.0.1"}})).status,404);
  await expectOutcome(await get(base,"/Patient","mock:"+staffEmail),401);
  for(const opts of [{client_id:"unknown"},{aud:"http://wrong.invalid/fhir"},{redirect_uri:"http://127.0.0.1:24681/wrong"},{consent:false},{code_challenge_method:"plain"},{scope:"patient/*.cruds"},{scope:"system/*.rs"},{scope:"user/Patient.rs"}]){
    const r=await json(base+SMART+"/authorize",staff,authBody(base,opts));assert.equal(r.status,400,JSON.stringify(opts));
  }
  assert.equal((await json(base+SMART+"/authorize",owner,authBody(base))).status,403);
  assert.equal((await json(base+SMART+"/authorize",headers("phase2-billing@example.invalid"),authBody(base))).status,403);
  assert.equal((await json(base+SMART+"/authorize",staff,authBody(base,{patientId:"phase2-foreign"}))).status,404);
  const a=await authorize(base);
  assert.equal(a.state,"state-fictional-12345");assert.ok(a.code.length===43);assert.equal(a.preview,true);
  assert.equal((await form(base+SMART+"/token",tokenBody(a.code,{code_verifier:"A".repeat(43)}))).status,400);
  assert.equal((await form(base+SMART+"/token",tokenBody(a.code,{redirect_uri:"http://127.0.0.1:24681/wrong"}))).status,400);
  const token=await exchange(base,a.code);
  assert.equal(token.patient,previewPatientLogicalId(ctx.clinic,"phase2-patient"));
  assert.equal(token.refresh_token,undefined);
  assert.equal((await form(base+SMART+"/token",tokenBody(a.code))).status,400);
  const another=await authorize(base);
  const results=await Promise.all([form(base+SMART+"/token",tokenBody(another.code)),form(base+SMART+"/token",tokenBody(another.code))]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);
});

test("FHIR read/search, identifier, code, date, patient isolation, pagination, revocation",async t=>{
  const base=await local(t);const ctx=await seed(base);const g=await grant(base);
  const token=g.access_token,pid=g.patient;
  let r=await get(base,"/Patient/"+pid,token);assert.equal(r.status,200);assert.equal(r.headers.get("cache-control"),"no-store");
  const p=await r.json();assert.equal(p.name[0].text,"Fictional Primary");
  assert.equal(p.meta.tag[0].code,"incomplete-test-preview");
  assert.equal(p.identifier[1].value,"MRN-phase2-patient");
  for(const q of ["?_id="+pid,"?name=primary&birthdate=1990-01-02","?identifier="+encodeURIComponent(p.identifier[1].system+"|"+p.identifier[1].value)]){
    const x=await (await get(base,"/Patient"+q,token)).json();assert.equal(x.type,"searchset");assert.equal(x.total,1);assert.equal(x.entry[0].fullUrl,base+FHIR+"/Patient/"+pid);
  }
  await expectOutcome(await get(base,"/Patient/"+previewPatientLogicalId(ctx.clinic,"phase2-other"),token),404);
  await expectOutcome(await get(base,"/Patient/"+previewPatientLogicalId(ctx.foreign,"phase2-foreign"),token),404);
  let x=await (await get(base,"/Patient?name=OTHER",token)).json();assert.equal(x.total,0);
  x=await (await get(base,"/Condition?patient=Patient/"+pid+"&code="+encodeURIComponent("http://hl7.org/fhir/sid/icd-10-cm|I10"),token)).json();assert.equal(x.total,1);assert.equal(x.entry[0].resource.subject.reference,base+FHIR+"/Patient/"+pid);
  x=await (await get(base,"/Observation?patient="+pid+"&code=8867-4&date=ge2026-12-02",token)).json();assert.equal(x.total,1);assert.equal(x.entry[0].resource.valueQuantity.value,74);
  x=await (await get(base,"/Observation?patient="+previewPatientLogicalId(ctx.clinic,"phase2-other"),token)).json();assert.equal(x.total,0);
  await expectOutcome(await get(base,"/MedicationRequest",token),403);
  for(const query of ["?_include=*","?code=foo,bar","?name=a","?date=2026-02-30","?patient=Patient%2Fbad%2Fx","?_count=100","?_count=1&_count=2"]){
    await expectOutcome(await get(base,"/Observation"+query,token),400);
  }
  const first=await (await get(base,"/Observation?_count=2",token)).json();assert.ok(first.total>2);assert.equal(first.entry.length,2);
  const next=first.link.find(l=>l.relation==="next");assert.ok(next);
  const second=await (await fetch(next.url,{headers:bearer(token)})).json();assert.equal(second.total,first.total);
  assert.ok(second.entry.every(e=>!first.entry.some(f=>f.fullUrl===e.fullUrl)));
  const altered=new URL(next.url);altered.searchParams.set("_count","3");await expectOutcome(await fetch(altered,{headers:bearer(token)}),400);
  const other=await grant(base);await expectOutcome(await fetch(next.url,{headers:bearer(other.access_token)}),400);
  assert.equal((await form(base+SMART+"/revoke",{token,client_id:client})).status,200);
  await expectOutcome(await get(base,"/Patient",token),401);
});

test("separate read/search permission, current role revalidation and no clinical writes",async t=>{
  const base=await local(t);const {person}=await seed(base);
  const onlyRead=await grant(base,{scope:"patient/Patient.r"});
  assert.equal((await get(base,"/Patient/"+onlyRead.patient,onlyRead.access_token)).status,200);
  await expectOutcome(await get(base,"/Patient",onlyRead.access_token),403);
  const onlySearch=await grant(base,{scope:"patient/Observation.s"});
  await expectOutcome(await get(base,"/Patient/"+onlySearch.patient,onlySearch.access_token),403);
  const x=await (await get(base,"/Observation",onlySearch.access_token)).json();assert.ok(x.total>0);
  await expectOutcome(await get(base,"/Observation/"+x.entry[0].resource.id,onlySearch.access_token),403);
  const write=await json(base+FHIR+"/Patient",bearer(onlyRead.access_token),{resourceType:"Patient",id:"illegal"});
  await expectOutcome(write,405);
  const a=await authorize(base);
  const suspended=await json(base+"/api/records",owner,{upserts:[{coll:"staff",item:{...person,access:{status:"Suspended",grants:[]}}}]});
  assert.equal(suspended.status,200,await suspended.text());
  assert.equal((await form(base+SMART+"/token",tokenBody(a.code))).status,403);
  await expectOutcome(await get(base,"/Patient/"+onlyRead.patient,onlyRead.access_token),403);
  await expectOutcome(await get(base,"/Patient/"+onlyRead.patient,onlyRead.access_token),401);
});
