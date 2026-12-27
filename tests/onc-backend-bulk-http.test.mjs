import {test} from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,randomUUID,sign} from "node:crypto";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {once} from "node:events";
import {backendConfig, BACKEND_FHIR} from "../lib/smart-backend-bulk.mjs";
import {buildClinicalPreview,previewPatientLogicalId} from "../lib/interoperability-preview.mjs";
const ROOT="/api/interoperability/backend",FHIR=BACKEND_FHIR,owner="backend-owner@example.invalid";
const keys=generateKeyPairSync("rsa",{modulusLength:2048}),jwk={...keys.publicKey.export({format:"jwk"}),kid:"fixture-key",alg:"RS384",use:"sig"};
const clinic="backend-clinic",client="backend-test",groupPath=FHIR+"/Group/authorized-clinic";
const tokenType="urn:ietf:params:oauth:client-assertion-type:jwt-bearer";
const as64=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
function assertion(base,{claims={},head={},key=keys.privateKey}={}){
  let ts=Math.floor(Date.now()/1000),h=as64({alg:"RS384",kid:jwk.kid,typ:"JWT",...head}),p=as64({iss:client,sub:client,aud:base+ROOT+"/token",exp:ts+120,jti:randomUUID(),...claims});
  return h+"."+p+"."+sign("sha384",Buffer.from(h+"."+p),key).toString("base64url");
}
function envFor(port,enabled=true){return {PORT:String(port),OWNER_EMAIL:owner,EDGE_STORE:"memory",EDGE_AUTH:"mock",EDGE_INTEROP_PREVIEW:"true",EDGE_INTEROP_BACKEND:enabled?"true":"false",EDGE_INTEROP_BACKEND_ORIGIN:"http://127.0.0.1:"+port,EDGE_INTEROP_BACKEND_CLIENT_ID:client,EDGE_INTEROP_BACKEND_CLINIC:clinic,EDGE_INTEROP_BACKEND_PATIENT_IDS:JSON.stringify(["backend-a","backend-b"]),EDGE_INTEROP_BACKEND_PUBLIC_JWK:JSON.stringify(jwk)};}
async function local(t,enabled=true){
  const listener=createServer();listener.listen(0,"127.0.0.1");await once(listener,"listening");const port=listener.address().port;await new Promise(r=>listener.close(r));
  const base="http://127.0.0.1:"+port;
  const child=spawn(process.execPath,["server.mjs"],{env:{...process.env,...envFor(port,enabled)},stdio:["ignore","pipe","pipe"]});
  let errors="";child.stderr.on("data",b=>errors+=b);child.stdout.on("data",()=>{});t.after(()=>child.kill());
  for(let i=0;i<100;i++){try{if((await fetch(base+"/health")).ok)return base;}catch{}if(child.exitCode!==null)break;await new Promise(r=>setTimeout(r,40));}
  throw Error("Fixture server failed: "+errors);
}
const ownerHeaders={Authorization:"Bearer mock:"+owner,"Content-Type":"application/json"};
async function seed(base){
  let r=await fetch(base+"/api/session",{headers:ownerHeaders});assert.equal(r.status,200,await r.clone().text());
  const other="foreign-backend-clinic";
  const rows=[{coll:"clinics",item:{id:clinic,name:"Fictional backend clinic",access:{status:"Active"}}},{coll:"clinics",item:{id:other,name:"Unapproved clinic",access:{status:"Active"}}}];
  for(const [id,c,name]of [["backend-a",clinic,"Fictional A"],["backend-b",clinic,"Fictional B"],["not-approved",clinic,"UNAPPROVED SAME CLINIC"],["foreign",other,"FOREIGN CLINIC"]]){
    rows.push({coll:"patients",item:{id,clinic:c,name,dob:"1990-01-01",dx:[["I10","Hypertension"]],vitalsLog:[{id:"v1",date:"2026-12-10",values:{pulse:70}}],allergies:"Penicillin",allergyList:{nkda:false,items:["Penicillin"],other:"",updatedAt:"2026-12-10T15:00:00Z"},vaccines:[{id:"tdap",name:"Tdap",status:"Historical / outside record",date:"2026-12-10"},{id:"b12",name:"Cyanocobalamin",status:"Administered onsite",date:"2026-12-10"}]}});
  }
  r=await fetch(base+"/api/records",{method:"POST",headers:ownerHeaders,body:JSON.stringify({upserts:rows})});assert.equal(r.status,200,await r.text());
}
const tokenRequest=(base,scope="system/*.rs",jwt=assertion(base))=>fetch(base+ROOT+"/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"client_credentials",client_assertion_type:tokenType,client_assertion:jwt,scope})});
async function grant(base,scope){const r=await tokenRequest(base,scope);assert.equal(r.status,200,await r.clone().text());assert.equal(r.headers.get("cache-control"),"no-store");return (await r.json()).access_token;}
const get=(url,token,options={})=>fetch(url,{...options,headers:{Authorization:"Bearer "+token,...options.headers}});
async function status(r,code){assert.equal(r.status,code,await r.clone().text());return r;}
test("backend config never enables real datastore, nonloopback or private key",()=>{
  const env=envFor(18999);
  assert.ok(backendConfig(env));assert.equal(backendConfig({...env,EDGE_STORE:"firestore"}),null);assert.equal(backendConfig({...env,EDGE_AUTH:"real"}),null);assert.equal(backendConfig({...env,EDGE_INTEROP_BACKEND_ORIGIN:"https://example.com"}),null);
  assert.equal(backendConfig({...env,EDGE_INTEROP_BACKEND_PUBLIC_JWK:JSON.stringify({...keys.privateKey.export({format:"jwk"}),kid:"fixture-key"})}),null);
});
test("all backend paths disabled by default, including discovery",async t=>{
  const base=await local(t,false);await status(await fetch(base+FHIR+"/.well-known/smart-configuration"),404);await status(await tokenRequest(base),404);
});
test("SMART discovery, signed private-key JWT, replay, invalid audience, scopes and tenant membership",async t=>{
  const base=await local(t);await seed(base);
  let r=await status(await fetch(base+FHIR+"/.well-known/smart-configuration"),200);const d=await r.json();assert.deepEqual(d.grant_types_supported,["client_credentials"]);assert.equal(d.token_endpoint,base+ROOT+"/token");
  await status(await fetch(base+FHIR+"/metadata",{headers:{"x-forwarded-for":"127.0.0.1"}}),404);
  const invalidKey=generateKeyPairSync("rsa",{modulusLength:2048});
  for(const o of [{claims:{aud:base+"/wrong"}},{claims:{sub:"different"}},{claims:{exp:Math.floor(Date.now()/1000)-1}},{claims:{exp:Math.floor(Date.now()/1000)+301}},{head:{alg:"none"}},{key:invalidKey.privateKey}]){
    await status(await tokenRequest(base,"system/*.rs",assertion(base,o)),401);
  }
  await status(await tokenRequest(base,"system/*.cruds"),400);
  const jwt=assertion(base),responses=await Promise.all([tokenRequest(base,"system/*.rs",jwt),tokenRequest(base,"system/*.rs",jwt)]);assert.deepEqual(responses.map(r=>r.status).sort(),[200,401]);
  const token=(await responses.find(r=>r.ok).json()).access_token;
  await status(await get(base+FHIR+"/Patient","mock:"+owner),401);
  r=await status(await get(base+FHIR+"/Patient?_count=1",token),200);const first=await r.json();assert.equal(first.total,2);assert.equal(first.entry.length,1);
  const next=first.link.find(x=>x.relation==="next").url;
  const second=await (await status(await get(next,token),200)).json();assert.equal(second.entry.length,1);assert.notEqual(first.entry[0].resource.id,second.entry[0].resource.id);
  for(const [c,id]of [[clinic,"not-approved"],["foreign-backend-clinic","foreign"]])await status(await get(base+FHIR+"/Patient/"+previewPatientLogicalId(c,id),token),404);
  const pid=previewPatientLogicalId(clinic,"backend-a");
  const allergy=await (await status(await get(base+FHIR+"/AllergyIntolerance?patient="+pid,token),200)).json();
  assert.equal(allergy.total,1);assert.equal(allergy.entry[0].resource.code.text,"Penicillin");
  const vaccine=await (await status(await get(base+FHIR+"/Immunization?patient="+pid+"&vaccine-code=115",token),200)).json();
  assert.equal(vaccine.total,1);assert.equal(vaccine.entry[0].resource.vaccineCode.coding[0].code,"115");
  const restricted=await grant(base,"system/Patient.r");
  await status(await get(base+FHIR+"/Patient",restricted),403);
  await status(await get(base+FHIR+"/Patient/"+previewPatientLogicalId(clinic,"backend-a"),restricted),200);
  await status(await get(base+FHIR+"/Observation",restricted),403);
  await status(await get(base+FHIR+"/Patient",token,{method:"POST"}),405);
});
test("Bulk Data group kickoff, poll, manifest & NDJSON; current scope and cancellation",async t=>{
  const base=await local(t);await seed(base);const token=await grant(base);
  let r=await status(await get(base+groupPath,token),200);const g=await r.json();assert.equal(g.quantity,2);
  const exp=base+groupPath+"/$export",prefer={Prefer:"respond-async"};
  await status(await get(exp,token),400);
  await status(await get(exp+"?_since=2026-01-01",token,{headers:prefer}),400);
  await status(await get(exp+"?_type=Binary",token,{headers:prefer}),400);
  const denied=await grant(base,"system/Group.r system/Patient.r");
  await status(await get(exp+"?_type=Observation",denied,{headers:prefer}),403);
  r=await status(await get(exp+"?_type=Patient,Observation,AllergyIntolerance,Immunization&_outputFormat=ndjson",token,{headers:prefer}),202);
  const job=r.headers.get("content-location");assert.ok(job.startsWith(base+ROOT+"/jobs/"));assert.equal((await get(job,"bad")).status,401);
  await status(await get(job,denied),403);
  let manifest;
  for(let i=0;i<100;i++){r=await get(job,token);if(r.status===200){manifest=await r.json();break;}assert.equal(r.status,202,await r.text());await new Promise(r=>setTimeout(r,30));}
  assert.ok(manifest);assert.equal(manifest.requiresAccessToken,true);assert.equal(manifest.request,exp+"?_type=Patient,Observation,AllergyIntolerance,Immunization&_outputFormat=ndjson");assert.equal(manifest.output.length,4);
  for(const f of manifest.output){
    await status(await get(f.url,denied),403);
    const response=await status(await get(f.url,token),200);assert.equal(response.headers.get("content-type"),"application/fhir+ndjson");assert.equal(response.headers.get("cache-control"),"no-store");const body=await response.text();assert.ok(body.endsWith("\n"));assert.doesNotMatch(body,/UNAPPROVED|FOREIGN/);
    const lines=body.trim().split("\n").map(JSON.parse);assert.equal(lines.length,f.count);assert.ok(lines.every(x=>x.resourceType===f.type));assert.equal(lines.length,2);
  }
  await status(await get(job,token,{method:"DELETE"}),202);await status(await get(job,token),404);
  for(const f of manifest.output)await status(await get(f.url,token),404);
  r=await fetch(base+"/api/admin/clinic-status",{method:"POST",headers:ownerHeaders,body:JSON.stringify({clinic,status:"Suspended",expected:"Active",category:"Other authorized reason",reason:"Fictional test",confirmed:true})});assert.equal(r.status,200,await r.clone().text());
  await status(await get(base+FHIR+"/Patient",token),403);
});

test("structured allergy mapping is conservative; recognized vaccines never convert injections",()=>{
  const chart={id:"fictional",clinic,name:"Fictional",allergies:"NKDA (no known drug allergies)",allergyList:{nkda:true,items:[],other:"",updatedAt:"2026-12-10T15:00:00Z"},vaccines:[{id:"v1",name:"Tdap",status:"Historical / outside record",date:"2026-12-10"},{id:"inj",name:"Cyanocobalamin injection",status:"Administered onsite",date:"2026-12-10"},{id:"no",name:"Tdap booster or B12",status:"Historical / outside record",date:"2026-12-10"},{id:"decl",name:"MMR",status:"Declined",date:"2026-12-10"},{id:"deferred",name:"MMR",status:"Deferred",date:"2026-12-10"}]};
  const map=p=>buildClinicalPreview(p,{standards:true}).bundle.entry.map(e=>e.resource);
  const rows=map(chart);
  assert.equal(rows.find(r=>r.resourceType==="AllergyIntolerance").code.coding[0].code,"409137002");
  const im=rows.filter(r=>r.resourceType==="Immunization");assert.equal(im.length,2);assert.equal(im.find(x=>x.vaccineCode.coding[0].code==="03").status,"not-done");
  assert.equal(map({...chart,allergies:"Penicillin"}).filter(r=>r.resourceType==="AllergyIntolerance").length,0);
  assert.equal(map({...chart,allergiesSource:"Patient reported"}).filter(r=>r.resourceType==="AllergyIntolerance").length,0);
  assert.equal(buildClinicalPreview(chart).bundle.entry.filter(e=>["AllergyIntolerance","Immunization"].includes(e.resource.resourceType)).length,0);
});
