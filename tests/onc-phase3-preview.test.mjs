import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {Readable} from "node:stream";
import {buildClinicalPreview,previewPatientLogicalId,readScopedClinicalPreview} from "../lib/interoperability-preview.mjs";
import {buildCdaSummary} from "../lib/cda-summary-preview.mjs";
import {buildEhiExport,EXPORT_LIMITS} from "../lib/ehi-export-preview.mjs";
import {createPhase3Service} from "../lib/onc-phase3-preview.mjs";
import {capabilityStatement,fhirReadSearch,serverResources} from "../lib/fhir-read-preview.mjs";
import {parsePatientScopes} from "../lib/smart-local-preview.mjs";
const now=()=>new Date("2026-12-24T12:00:00.000Z");
const sha=x=>createHash("sha256").update(x).digest("hex");
const b64=x=>Buffer.from(x).toString("base64");
const clinic="clinic-a", patient="p-a", at="2026-12-23T10:00:00.000Z", date="2026-12-23";
const fixtureChart={id:patient,clinic,name:"Synthetic <patient> & family",dob:"2000-02-29",allergies:"Recorded reaction <not markup>",dx:[["I10","Example & diagnosis"]],
  gender:"not administrative",vaccines:[{id:"vacc-1",name:"Unclassified injection",date,status:"Administered onsite"}],
  vitalsLog:[{id:"vs1",date,values:{pulse:72}}],medications:[],docs:[{id:"inline",name:"test.txt",size:3,data:"data:text/plain;base64,"+b64("abc")}],
  clinicalHistory:{family:"Fictional",accessToken:"DO_NOT_EXPORT_HISTORY_TOKEN"},signPin:"NO_SIGN_PIN",internalSecret:"NO_INTERNAL"};
const appt={id:"appt",clinic,patient,date,status:"Completed",mode:"In person",type:"Follow-up"};
const note={id:"note",clinic,patient,date,appointment:appt.id,status:"Signed",providerSignature:{name:"Synthetic clinician",at},
  signedBody:{id:"note",identity:{patientId:patient,clinic:"Clinic name"},date,type:"Follow-up",body:"Frozen body <&>",dx:[]},
  s:"Later mutable text",addenda:[]};
const disp={id:"disp",clinic,patient,name:"Fictional medication",strength:"10 mg",quantity:30,unit:"tablets",date,at,rxOrder:"rx",void:null,signIntent:true,dispenseStaffConfirmed:true,prescriberName:"Synthetic prescriber",dispensedById:"staff"};
const rx={id:"rx",clinic,patient,date,name:"Fictional medication",strength:"10 mg",status:"Signed • dispensed onsite",fulfillment:"stock",dispenseId:"disp",signIntent:true,signedAt:at};
const fakePdf=Buffer.from("%PDF-1.4\nfictional\n%%EOF");
function memory(){
  const maps=new Map(),writes=[];
  const put=(coll,id,data)=>maps.set(coll+"/"+id,{...structuredClone(data),_id:id});
  const record=(coll,item)=>put("records",coll+"__"+item.id,{coll,rid:item.id,clinic:coll==="clinics"?item.id:item.clinic,patient:coll==="patients"?item.id:item.patient||"",data:JSON.stringify(item)});
  const storage={get:async(c,i)=>structuredClone(maps.get(c+"/"+i)||null),query:async(c,filters=[])=>[...maps].filter(([k,v])=>k.startsWith(c+"/")&&filters.every(([f,x])=>v[f]===x)).map(([k,v])=>structuredClone(v)),
    commit:async w=>{for(const x of w){assert.equal(x.createOnly,true);assert.equal(x.coll,"interoperabilityPreviewAudit");writes.push(x);put(x.coll,x.id,x.fields);}}};
  record("clinics",{id:clinic,name:"Synthetic <clinic>",access:{status:"Active"}});
  record("staff",{id:"staff",clinic,name:"Fictional clinician",role:"Subadministrator",access:{status:"Active"}});
  put("users","actor",{kind:"staff",status:"Active",clinic,recordId:"staff"});
  record("patients",fixtureChart);
  record("patients",{id:"p-second",clinic,name:"SECOND SAME CLINIC",dob:"1990-01-01"});
  record("patients",{id:"p-foreign",clinic:"clinic-b",name:"FOREIGN CLINIC",dob:"1990-01-01"});
  record("notes",note);record("notes",{...note,id:"masked",masked:{reason:"Private"},signedBody:{...note.signedBody,id:"masked",body:"MASKED-CONTENT"}});
  record("appointments",appt);record("dispenses",disp);record("rxOrders",rx);
  record("patientCharges",{id:"charge",clinic,patient,amount:100,description:"Clinical charge",cardToken:"NO_CARD_TOKEN",kind:"Other patient charge"});
  record("claims",{id:"claim",clinic,patient,charge:125,pos:"11",note:"note"});
  record("financeDocs",{id:"invoice",clinic,patient,number:"INV-TEST",type:"Invoice",lines:[{charge:"charge",amount:100,balance:100}]});
  record("threads",{id:"thread",clinic,patient,text:"DEFERRED_THREAD"});
  record("migrationArchives",{id:"archive",clinic,patient,raw:"MULTI_PATIENT_SOURCE"});
  put("screeningSubmissions","survey",{clinic,patient,appointment:appt.id,data:JSON.stringify({id:"survey",patient,appointment:appt.id,kind:"phq",score:7,answers:{a:1},token:"NO_SURVEY_TOKEN"})});
  put("scanIndex","file",{clinic,patient,type:"application/pdf",size:String(fakePdf.length),hash:sha(fakePdf),name:"Synthetic scan.pdf"});
  put("scanFiles","file",{data:fakePdf.toString("base64")});
  put("scanIndex","missing",{clinic,patient,type:"application/pdf",size:"8",hash:"bad"});
  put("scanIndex","tombstone",{clinic,patient,type:"application/pdf",deletedAt:at,deleteReason:"Synthetic removal"});
  put("scanIndex","other",{clinic:"clinic-b",patient:"p-foreign",type:"application/pdf",hash:sha(fakePdf)});
  put("scanFiles","other",{data:b64("FOREIGN FILE")});
  put("telehealthVisitLinks","link",{clinic,patient,secret:"TELEHEALTH_SECRET"});
  return {storage,put,record,writes,maps};
}
const env={EDGE_STORE:"memory",EDGE_AUTH:"mock",EDGE_INTEROP_PREVIEW:"true",EDGE_INTEROP_FHIR:"true",EDGE_INTEROP_PHASE3:"true",
  EDGE_INTEROP_TEST_ORIGIN:"http://127.0.0.1:12345",EDGE_INTEROP_TEST_CLIENT_ID:"local-client",
  EDGE_INTEROP_TEST_REDIRECT_URI:"http://127.0.0.1:12346/callback",PORT:"12345"};
const who={kind:"staff",role:"Subadministrator",clinic,recordId:"staff",uid:"actor"};
const ROOT="/api/interoperability/phase3", SINGLE=ROOT+"/ehi/patient", POP=ROOT+"/ehi/population", CDA=ROOT+"/cda-summary";
function req(path,body={},over={}){
  return Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]),{url:path,method:"POST",socket:{remoteAddress:"127.0.0.1"},
    headers:{host:"127.0.0.1:12345","content-type":"application/json"},...over});
}
const call=(s,path,body,over)=>s(req(path,body,over),path);
const type=(r,t)=>r.bundle.entry.filter(e=>e.resource.resourceType===t).map(e=>e.resource);
test("FHIR mapping uses only actual dispenses, completed corroborated encounters and signed immutable note bodies",()=>{
  const x=buildClinicalPreview(fixtureChart,{rxOrders:[rx],dispenses:[disp,{...disp,id:"void",void:{at}},{...disp,id:"foreign",patient:"other"}],
    appointments:[appt,{...appt,id:"booked",status:"Scheduled"},{...appt,id:"no-note"}],
    notes:[note,{...note,id:"draft",status:"Draft"},{...note,id:"hidden",masked:{reason:"error"}},{...note,id:"wrong",signedBody:{...note.signedBody,id:"wrong",identity:{patientId:"other"}}}]});
  const ds=type(x,"MedicationDispense"),es=type(x,"Encounter"),ns=type(x,"DocumentReference");
  assert.equal(ds.length,1);assert.equal(ds[0].status,"completed");assert.equal(ds[0].quantity.value,30);
  assert.equal(type(x,"MedicationRequest")[0].status,"completed");
  assert.equal(ds[0].authorizingPrescription[0].reference,"urn:uuid:"+type(x,"MedicationRequest")[0].id);
  assert.equal(es.length,1);assert.equal(es[0].status,"finished");assert.equal(es[0].period.start,date);
  assert.equal(ns.length,1);assert.equal(Buffer.from(ns[0].content[0].attachment.data,"base64").toString(),"Frozen body <&>");
  assert.equal(ns[0].context.encounter[0].reference,"urn:uuid:"+es[0].id);
  assert.ok(x.warnings.includes("IMMUNIZATIONS_NOT_EXPORTED"));
  assert.equal(type(x,"Immunization").length,0);assert.equal(type(x,"AllergyIntolerance").length,0);
  const draft=buildClinicalPreview(fixtureChart,{rxOrders:[{...rx,status:"Draft"}],dispenses:[disp,{...disp,id:"unattested",signIntent:false}]});
  assert.equal(type(draft,"MedicationDispense").length,1);
  assert.equal(type(draft,"MedicationDispense")[0].authorizingPrescription,undefined);
  assert.ok(draft.warnings.includes("DISPENSE_PRESCRIPTION_LINK_NOT_MAPPED"));
});
test("Phase 1 collection contract stays unchanged; expanded mapping requires explicit adapter option",async()=>{
  const m=memory();
  const prior=await readScopedClinicalPreview(clinic,patient,m.storage);
  assert.equal(type(prior,"DocumentReference").length,0);
  const expanded=await readScopedClinicalPreview(clinic,patient,m.storage,true);
  assert.equal(type(expanded,"DocumentReference").length,1);
});
test("new resource types appear in capability, enforce scope, and support patient search",()=>{
  const base="http://127.0.0.1:12345/api/interoperability/fhir", x=buildClinicalPreview(fixtureChart,{dispenses:[disp],appointments:[appt],notes:[note]});
  const types=capabilityStatement(base).rest[0].resource.map(r=>r.type);
  for(const t of ["MedicationDispense","Encounter","DocumentReference"])assert.ok(types.includes(t));
  const entries=serverResources(x,base);
  const args={type:"DocumentReference",params:new URLSearchParams({patient:previewPatientLogicalId(clinic,patient)}),entries,
    grant:{permissions:parsePatientScopes("patient/DocumentReference.s").permissions,expires:Date.now()+60000},tokenHash:"test",now:Date.now(),base,cursorSecret:Buffer.alloc(32)};
  assert.equal(fhirReadSearch(args).total,1);
  assert.throws(()=>fhirReadSearch({...args,id:type(x,"DocumentReference")[0].id}),e=>e.status===403);
  assert.equal(fhirReadSearch({...args,params:new URLSearchParams({patient:previewPatientLogicalId(clinic,"other")})}).total,0);
});
test("single-patient export is computable, scoped, selected-field only, with file checks and explicit gaps",async()=>{
  const m=memory(), result=await buildEhiExport({clinic,patient,storage:m.storage,now});
  assert.equal(result.complete,false);assert.equal(result.scope,"single-patient");assert.equal(result.patientCount,1);
  assert.equal(result.formatDocumentation.publicUrl,null);
  const p=result.patients[0],raw=JSON.stringify(result);
  for(const secret of ["NO_SIGN_PIN","NO_INTERNAL","DO_NOT_EXPORT_HISTORY_TOKEN","NO_CARD_TOKEN","NO_SURVEY_TOKEN","FOREIGN CLINIC","SECOND SAME CLINIC","TELEHEALTH_SECRET","MASKED-CONTENT","DEFERRED_THREAD","MULTI_PATIENT_SOURCE"])assert.ok(!raw.includes(secret),secret);
  assert.equal(p.records.find(r=>r.collection==="patientCharges").data.amount,100);
  assert.equal(p.records.find(r=>r.collection==="claims").data.charge,125);
  assert.equal(p.records.find(r=>r.collection==="financeDocs").data.lines[0].balance,100);
  for(const r of p.records)assert.equal(r.sha256,sha(JSON.stringify(r.data)));
  assert.equal(p.records.find(r=>r.collection==="notes").data.signedBody.body,"Frozen body <&>");
  assert.equal(p.screenings[0].data.score,7);
  assert.equal(p.attachments.find(a=>a.id==="inline").file.sha256,sha("abc"));
  assert.equal(p.attachments.find(a=>a.id==="file").file.sha256,sha(fakePdf));
  assert.equal(p.attachments.find(a=>a.id==="missing").status,"missing-or-invalid");
  assert.equal(p.attachments.find(a=>a.id==="tombstone").status,"deleted-tombstone");
  assert.ok(p.manifest.issues.includes("MASKED_NOTE_CONTENT_DEFERRED"));
  assert.ok(p.manifest.issues.includes("SCAN_FILE_MISSING_OR_INTEGRITY_FAILURE"));
  assert.equal(p.manifest.records.threads.status,"deferred");
  assert.equal(p.manifest.serverStores.telehealthVisitLinks.status,"deferred");
});
test("population export only covers the authorized clinic; over-budget requests fail instead of providing a partial result",async()=>{
  const m=memory(),result=await buildEhiExport({clinic,storage:m.storage,now});
  assert.equal(result.scope,"clinic-population");assert.deepEqual(result.patients.map(x=>x.patientId),[patient,"p-second"]);
  for(let i=0;i<EXPORT_LIMITS.patients;i++)m.record("patients",{id:"limit-"+i,clinic,name:"synthetic"});
  await assert.rejects(buildEhiExport({clinic,storage:m.storage,now}),e=>e.status===413);
});
test("foreign patient, conflicting nested patient, malformed index and unreviewed sources fail closed",async()=>{
  let m=memory();await assert.rejects(buildEhiExport({clinic,patient:"p-foreign",storage:m.storage,now}),e=>e.status===404);
  m.record("patients",{...fixtureChart,medications:[{id:"bad",patient:"other",name:"foreign"}]});
  await assert.rejects(buildEhiExport({clinic,patient,storage:m.storage,now}),e=>e.status===422);
  m=memory();m.put("records","appointments__appt",{coll:"appointments",rid:"appt",clinic,patient,data:JSON.stringify({...appt,clinic:"clinic-b"})});
  await assert.rejects(buildEhiExport({clinic,patient,storage:m.storage,now}),e=>e.status===422);
  m=memory();m.record("unknownSource",{id:"unknown",clinic,patient});
  await assert.rejects(buildEhiExport({clinic,patient,storage:m.storage,now}),e=>e.status===422);
});
test("bad scan checksum and invalid inline bytes are reported and not disclosed",async()=>{
  const m=memory();m.put("scanFiles","file",{data:b64("WRONG FILE")});
  m.record("patients",{...fixtureChart,docs:[{id:"inline",size:3,data:"data:text/plain;base64,!!"}]});
  const r=await buildEhiExport({clinic,patient,storage:m.storage,now}),p=r.patients[0];
  assert.equal(p.attachments.find(a=>a.id==="file").file,undefined);
  assert.equal(p.attachments.find(a=>a.id==="inline").file,undefined);
  assert.ok(p.manifest.issues.includes("INLINE_DOCUMENT_MISSING_OR_INVALID"));
  assert.ok(!JSON.stringify(r).includes(b64("WRONG FILE")));
});
test("CDA narrative escapes markup, retains recorded allergy and injection text, and never claims template conformance",()=>{
  const x=buildClinicalPreview(fixtureChart,{dispenses:[disp],notes:[note],appointments:[appt]});
  const xml=buildCdaSummary({chart:fixtureChart,preview:x,clinicName:"Synthetic <clinic>",now:now()});
  assert.match(xml,/xmlns="urn:hl7-org:v3"/);
  assert.match(xml,/SYNTHETIC ENGINEERING PREVIEW/);
  assert.match(xml,/Synthetic &lt;patient&gt; &amp; family/);
  assert.match(xml,/Recorded reaction &lt;not markup&gt;/);
  assert.match(xml,/Unclassified vaccine and injection records/);
  assert.match(xml,/administrativeGenderCode nullFlavor="NI"/);
  assert.doesNotMatch(xml,/<templateId|<!DOCTYPE|<!ENTITY|<patient> & family|Frozen body/);
  assert.throws(()=>buildCdaSummary({chart:{...fixtureChart,allergies:"illegal\0character"},preview:x,clinicName:"Synthetic",now:now()}),e=>e.status===422);
});
test("extra activation gates and loopback restrictions deny without authentication or storage access",async()=>{
  const forbid=()=>assert.fail("unexpected access");
  const storage={get:forbid,query:forbid,commit:forbid};
  for(const e of [{...env,EDGE_INTEROP_PHASE3:"false"},{...env,EDGE_STORE:"firestore"},{...env,EDGE_AUTH:"real"},{...env,EDGE_INTEROP_FHIR:"false"}]){
    const s=createPhase3Service({env:e,storage,session:forbid});
    assert.equal((await call(s,SINGLE,{patientId:patient})).status,404);
  }
  const s=createPhase3Service({env,storage,session:forbid});
  for(const o of [{socket:{remoteAddress:"10.9.8.7"}},{headers:{host:"other.invalid"}},{headers:{host:"127.0.0.1:12345","x-forwarded-for":"127.0.0.1"}}])
    assert.equal((await call(s,SINGLE,{patientId:patient},o)).status,404);
});
test("exports require active home-clinic Subadministrator; CDA accepts clinical roles; audit required for disclosure",async()=>{
  const m=memory();let actor=who;
  let s=createPhase3Service({env,storage:m.storage,session:async()=>actor,now});
  assert.equal((await call(s,SINGLE,{patientId:patient,clinic:"clinic-b"})).status,400);
  assert.equal((await call(s,SINGLE,{patientId:"p-foreign"})).status,404);
  let r=await call(s,SINGLE,{patientId:patient});
  assert.equal(r.status,200,r.body);assert.equal(JSON.parse(r.body).patientCount,1);assert.equal(r.headers["Cache-Control"],"no-store");
  assert.match(r.headers["Content-Disposition"],/\.json/);
  r=await call(s,POP,{});assert.equal(r.status,200);assert.equal(JSON.parse(r.body).patientCount,2);
  actor={...who,role:"Clinician"};m.record("staff",{id:"staff",clinic,role:"Clinician",access:{status:"Active"}});
  assert.equal((await call(s,SINGLE,{patientId:patient})).status,403);
  r=await call(s,CDA,{patientId:patient});assert.equal(r.status,200,r.body);assert.match(r.contentType,/application\/xml/);assert.match(r.body,/ClinicalDocument/);
  actor={...who,role:"Subadministrator"};m.record("staff",{id:"staff",clinic,role:"Subadministrator",access:{status:"Suspended"}});
  assert.equal((await call(s,SINGLE,{patientId:patient})).status,403);
  m.record("staff",{id:"staff",clinic,role:"Subadministrator",access:{status:"Active"}});
  s=createPhase3Service({env,storage:{...m.storage,commit:async()=>{throw Error("private audit error");}},session:async()=>actor,now});
  r=await call(s,SINGLE,{patientId:patient});assert.equal(r.status,500);assert.doesNotMatch(r.body,/Synthetic <patient>|private audit error/);
  assert.equal(m.writes.length,3);
  assert.ok(m.writes.every(w=>!JSON.stringify(w).includes("Frozen body")));
});
test("oversize exports fail closed rather than silently truncating data",async()=>{
  const m=memory();
  for(let i=0;i<6;i++)m.record("reminders",{id:"long-"+i,clinic,patient,text:"x".repeat(1500000)});
  await assert.rejects(buildEhiExport({clinic,patient,storage:m.storage,now}),e=>e.status===413);
});
