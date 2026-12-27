import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {Readable} from "node:stream";
process.env.EDGE_STORE="memory";
process.env.EDGE_AUTH="mock";
const {store}=await import("../lib/store.mjs");
const {phase2Config,parsePatientScopes,createPhase2Service,FHIR_ROOT,AUTH_ROOT}=await import("../lib/smart-local-preview.mjs");
const {serverResources}=await import("../lib/fhir-read-preview.mjs");

const env={EDGE_STORE:"memory",EDGE_AUTH:"mock",EDGE_INTEROP_PREVIEW:"true",EDGE_INTEROP_FHIR:"true",
  EDGE_INTEROP_TEST_ORIGIN:"http://127.0.0.1:12345",EDGE_INTEROP_TEST_CLIENT_ID:"local-client",
  EDGE_INTEROP_TEST_REDIRECT_URI:"http://127.0.0.1:12346/callback",PORT:"12345"};
const cfg=phase2Config(env);
const who={kind:"staff",role:"Clinician",clinic:"clinic-a",recordId:"staff-a",uid:"user-a"};
const record=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,clinic:coll==="clinics"?item.id:item.clinic,patient:coll==="patients"?item.id:item.patient||"",data:JSON.stringify(item)}});
await store.commit([
  {coll:"users",id:who.uid,fields:{kind:"staff",status:"Active",clinic:who.clinic,recordId:who.recordId}},
  record("clinics",{id:who.clinic,access:{status:"Active"}}),
  record("staff",{id:who.recordId,clinic:who.clinic,role:"Clinician",access:{status:"Active"}}),
  record("patients",{id:"synthetic-chart",clinic:who.clinic,name:"Synthetic chart",dob:"2000-01-01"})
]);
const verifier="a".repeat(43),challenge=createHash("sha256").update(verifier).digest("base64url");
const auth={response_type:"code",client_id:cfg.clientId,redirect_uri:cfg.redirectUri,aud:cfg.base,scope:"patient/*.rs",state:"synthetic-state-123",code_challenge:challenge,code_challenge_method:"S256",patientId:"synthetic-chart",consent:true};
const exchange=code=>({grant_type:"authorization_code",client_id:cfg.clientId,redirect_uri:cfg.redirectUri,code,code_verifier:verifier});
function req(path,{method="GET",headers={},body,form=false,remote="127.0.0.1"}={}){
  const chunks=body?[Buffer.from(form?new URLSearchParams(body).toString():JSON.stringify(body))]:[];
  return Object.assign(Readable.from(chunks),{url:path,method,socket:{remoteAddress:remote},headers:{host:cfg.host,...(body?{"content-type":form?"application/x-www-form-urlencoded":"application/json"}:{}),...headers}});
}
const call=(s,path,opts)=>s(req(path,opts),path.split("?")[0]);
const authCode=async s=>{
  const r=await call(s,AUTH_ROOT+"/authorize",{method:"POST",body:auth});assert.equal(r.status,200);return r.data.code;
};
const token=async(s,code)=>{
  const r=await call(s,AUTH_ROOT+"/token",{method:"POST",form:true,body:exchange(code)});assert.equal(r.status,200);return r.data.access_token;
};
test("configuration requires explicit mock memory, local port and fixed loopback client",()=>{
  assert.ok(cfg);
  for(const e of [{...env,EDGE_INTEROP_PREVIEW:"false"},{...env,EDGE_INTEROP_FHIR:"false"},{...env,EDGE_STORE:"firestore"},{...env,EDGE_AUTH:"real"},
    {...env,EDGE_INTEROP_TEST_ORIGIN:"https://example.com"},{...env,EDGE_INTEROP_TEST_ORIGIN:"http://127.0.0.1:12349"},
    {...env,EDGE_INTEROP_TEST_REDIRECT_URI:"https://example.com/callback"},{...env,EDGE_INTEROP_TEST_REDIRECT_URI:"http://127.0.0.1:12346/callback?dynamic=yes"},
    {...env,EDGE_INTEROP_TEST_CLIENT_ID:"*"}])assert.equal(phase2Config(e),null);
});
test("scope parsing denies unsupported and ambiguous scopes",()=>{
  assert.equal(parsePatientScopes("launch/patient patient/Patient.r patient/Observation.s").permissions.get("Patient").has("s"),false);
  assert.equal(parsePatientScopes("patient/*.rs").permissions.get("DiagnosticReport").has("r"),true);
  for(const x of ["","launch/patient","patient/*.cruds","user/*.rs","system/*.rs","openid","patient/Patient.rs?name=x","patient/Patient.rs patient/Patient.rs","patient/Patient.rs  patient/Condition.r","patient/NotAResource.rs"]){
    assert.throws(()=>parsePatientScopes(x));
  }
});
test("disabled or proxied request never reads local chart or auth session",async()=>{
  const noTouch={get:()=>assert.fail("unexpected store read"),query:()=>assert.fail("unexpected store query"),commit:()=>assert.fail("unexpected store write")};
  const denySession=()=>assert.fail("unexpected session");
  const s=createPhase2Service({env,storage:noTouch,session:denySession});
  for(const opts of [{remote:"10.0.0.1"},{headers:{host:"example.invalid"}},{headers:{"x-forwarded-for":"127.0.0.1"}},{headers:{origin:"http://evil.invalid"}}]){
    const r=await call(s,FHIR_ROOT+"/metadata",opts);assert.equal(r.status,404);
  }
  const live=createPhase2Service({env:{...env,EDGE_STORE:"firestore"},storage:noTouch,session:denySession});
  assert.equal((await call(live,AUTH_ROOT+"/authorize",{method:"POST",body:auth})).status,404);
});
test("authorization code and bearer expiry, audit records contain no secrets",async()=>{
  let clock=Date.now();
  const s=createPhase2Service({env,storage:store,now:()=>clock,session:async()=>who});
  const expired=await authCode(s);clock+=60_001;
  const denied=await call(s,AUTH_ROOT+"/token",{method:"POST",form:true,body:exchange(expired)});
  assert.equal(denied.status,400);assert.equal(denied.data.error,"invalid_grant");
  const code=await authCode(s),access=await token(s,code);
  let r=await call(s,FHIR_ROOT+"/Patient",{headers:{authorization:"Bearer "+access}});assert.equal(r.status,200);
  const audits=await store.query("interoperabilityPreviewAudit");
  assert.ok(audits.some(x=>x.action==="fhir-search"&&x.actor===who.uid&&x.patient==="synthetic-chart"));
  const raw=JSON.stringify(audits);
  for(const secret of [code,access,verifier,challenge])assert.ok(!raw.includes(secret));
  clock+=300_001;
  r=await call(s,FHIR_ROOT+"/Patient",{headers:{authorization:"Bearer "+access}});assert.equal(r.status,401);
});
test("audit failure denies data even after a valid synthetic grant",async()=>{
  let auditFail=false;
  const storage={get:(...a)=>store.get(...a),query:(...a)=>store.query(...a),commit:writes=>{
    assert.ok(writes.every(w=>w.createOnly&&w.coll==="interoperabilityPreviewAudit"));
    if(auditFail)throw Error("internal fictional audit error");
    return store.commit(writes);
  }};
  const s=createPhase2Service({env,storage,session:async()=>who});
  const access=await token(s,await authCode(s));auditFail=true;
  const r=await call(s,FHIR_ROOT+"/Patient",{headers:{authorization:"Bearer "+access}});
  assert.equal(r.status,500);assert.equal(r.data.resourceType,"OperationOutcome");
  assert.doesNotMatch(JSON.stringify(r.data),/Synthetic chart|internal fictional audit error/);
});
test("reference rewriting preserves natural language and tags standalone resources",()=>{
  const preview={bundle:{entry:[{fullUrl:"urn:uuid:p",resource:{resourceType:"Patient",id:"p",name:[{text:"urn:uuid:p"}]}},{fullUrl:"urn:uuid:o",resource:{resourceType:"Observation",id:"o",subject:{reference:"urn:uuid:p"},note:[{text:"urn:uuid:p"}]}}]}};
  const mapped=serverResources(preview,cfg.base);
  assert.equal(mapped[0].resource.name[0].text,"urn:uuid:p");
  assert.equal(mapped[1].resource.note[0].text,"urn:uuid:p");
  assert.equal(mapped[1].resource.subject.reference,cfg.base+"/Patient/p");
  assert.equal(mapped[1].resource.meta.tag[0].code,"incomplete-test-preview");
  assert.equal(preview.bundle.entry[1].resource.subject.reference,"urn:uuid:p");
});
