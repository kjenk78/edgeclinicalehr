import {test} from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {createServer} from "node:net";
import {createHash,randomBytes} from "node:crypto";
const P="/api/interoperability/phase3",FHIR="/api/interoperability/fhir",SMART="/api/interoperability/smart-preview";
const owner="phase3-owner@example.invalid",sub="phase3-sub@example.invalid",clin="phase3-clin@example.invalid";
const h=email=>({Authorization:"Bearer mock:"+email,"Content-Type":"application/json"});
const post=(base,path,email,body)=>fetch(base+path,{method:"POST",headers:h(email),body:JSON.stringify(body)});
async function local(t,enabled){
  const listener=createServer();listener.listen(0,"127.0.0.1");await once(listener,"listening");
  const port=listener.address().port;await new Promise(r=>listener.close(r));const base="http://127.0.0.1:"+port;
  const child=spawn(process.execPath,["server.mjs"],{env:{...process.env,PORT:String(port),OWNER_EMAIL:owner,EDGE_STORE:"memory",EDGE_AUTH:"mock",
    EDGE_INTEROP_PREVIEW:"true",EDGE_INTEROP_FHIR:"true",EDGE_INTEROP_PHASE3:enabled,
    EDGE_INTEROP_TEST_ORIGIN:base,EDGE_INTEROP_TEST_CLIENT_ID:"phase3-test",EDGE_INTEROP_TEST_REDIRECT_URI:"http://127.0.0.1:24681/callback"},stdio:["ignore","pipe","pipe"]});
  let errors="";child.stderr.on("data",d=>errors+=d);child.stdout.on("data",()=>{});t.after(()=>child.kill());
  for(let i=0;i<100;i++){try{if((await fetch(base+"/health")).ok)return base;}catch{}if(child.exitCode!==null)break;await new Promise(r=>setTimeout(r,40));}
  throw Error("Test server failed: "+errors);
}
async function seed(base){
  let r=await fetch(base+"/api/session",{headers:h(owner)});assert.equal(r.status,200);
  const clinic=(await r.json()).db.clinics[0].id,foreign="phase3-foreign";
  const upserts=[
    {coll:"clinics",item:{id:foreign,name:"Foreign synthetic clinic",access:{status:"Active"}}},
    {coll:"patients",item:{id:"p3-one",clinic,name:"Fictional & patient",dob:"2000-01-01",dx:[["I10","Example"]],allergies:"Recorded <text>"}},
    {coll:"patients",item:{id:"p3-two",clinic,name:"Fictional two",dob:"2001-01-01"}},
    {coll:"patients",item:{id:"p3-foreign",clinic:foreign,name:"FOREIGN",dob:"2001-01-01"}},
    {coll:"staff",item:{id:"p3-sub",clinic,name:"Synthetic subadmin",role:"Subadministrator",access:{status:"Active",grants:[]}}},
    {coll:"staff",item:{id:"p3-clin",clinic,name:"Synthetic clinician",role:"Clinician",access:{status:"Active",grants:[]}}}
  ];
  r=await post(base,"/api/records",owner,{upserts});assert.equal(r.status,200,await r.clone().text());
  for(const [email,recordId] of [[sub,"p3-sub"],[clin,"p3-clin"]]){
    const a=await post(base,"/api/invite",owner,{kind:"staff",email,recordId});assert.equal(a.status,200,await a.clone().text());
  }
}
test("Phase 3 routes disabled by default even when Phase 2 is enabled",async t=>{
  const base=await local(t,"false");
  for(const suffix of ["/ehi/patient","/ehi/population","/cda-summary"])assert.equal((await post(base,P+suffix,owner,{patientId:"p3-one"})).status,404);
  assert.equal((await fetch(base+FHIR+"/metadata")).status,200);
});
test("actual HTTP export and CDA routes enforce home-clinic staff roles and respond as downloadable files",async t=>{
  const base=await local(t,"true");await seed(base);
  let r=await post(base,P+"/ehi/patient",sub,{patientId:"p3-one"});assert.equal(r.status,200,await r.clone().text());
  assert.match(r.headers.get("content-disposition"),/attachment; filename=".*\.json"/);assert.equal(r.headers.get("cache-control"),"no-store");
  const e=await r.json();assert.equal(e.complete,false);assert.equal(e.patientCount,1);assert.equal(e.patients[0].patientId,"p3-one");
  r=await post(base,P+"/ehi/population",sub,{});assert.equal(r.status,200,await r.clone().text());assert.deepEqual((await r.json()).patients.map(p=>p.patientId),["p3-one","p3-two"]);
  for(const email of [owner,clin])assert.equal((await post(base,P+"/ehi/patient",email,{patientId:"p3-one"})).status,403);
  assert.equal((await post(base,P+"/ehi/patient",sub,{patientId:"p3-foreign"})).status,404);
  assert.equal((await post(base,P+"/ehi/population",sub,{clinic:"phase3-foreign"})).status,400);
  r=await post(base,P+"/cda-summary",clin,{patientId:"p3-one"});assert.equal(r.status,200,await r.clone().text());
  assert.match(r.headers.get("content-type"),/^application\/xml/);assert.match(r.headers.get("content-disposition"),/\.xml"/);
  const xml=await r.text();assert.match(xml,/Fictional &amp; patient/);assert.match(xml,/Recorded &lt;text&gt;/);assert.doesNotMatch(xml,/FOREIGN|<templateId/);
  // The new FHIR resources are available via an explicit, patient-scoped
  // Phase 2 grant, not by presenting the existing staff token.
  const verifier=randomBytes(48).toString("base64url"),challenge=createHash("sha256").update(verifier).digest("base64url");
  r=await post(base,SMART+"/authorize",clin,{response_type:"code",client_id:"phase3-test",redirect_uri:"http://127.0.0.1:24681/callback",
    aud:base+FHIR,scope:"patient/DocumentReference.s",state:"state-phase3-fictional",code_challenge:challenge,code_challenge_method:"S256",patientId:"p3-one",consent:true});
  assert.equal(r.status,200,await r.clone().text());const {code}=await r.json();
  r=await fetch(base+SMART+"/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"authorization_code",client_id:"phase3-test",redirect_uri:"http://127.0.0.1:24681/callback",code,code_verifier:verifier})});
  assert.equal(r.status,200,await r.clone().text());const {access_token}=await r.json(),headers={Authorization:"Bearer "+access_token};
  r=await fetch(base+FHIR+"/DocumentReference",{headers});assert.equal(r.status,200);assert.equal((await r.json()).total,0);
  assert.equal((await fetch(base+FHIR+"/Encounter",{headers})).status,403);
});
