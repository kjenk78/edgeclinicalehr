// Synthetic-only patient-record export prototype. Not a DRS determination,
// complete EHI export, backup/restore format, or patient population Bulk Data API.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { readPreviewChart } from "./interoperability-preview.mjs";
import { PilotError } from "./fhir-read-preview.mjs";

const ID = /^[A-Za-z0-9_-]{1,120}$/;
const id = x => typeof x === "string" && ID.test(x);
const plain = x => x && typeof x === "object" && !Array.isArray(x);
const list = x => Array.isArray(x) ? x : [];
const fail = (status,message) => { throw new PilotError(status,"invalid",message); };
const sha = x => createHash("sha256").update(x).digest("hex");
export const EXPORT_LIMITS = Object.freeze({ patients:20, recordsPerPatient:1000, attachmentsPerPatient:100, bytes:8*1024*1024 });
const chartFields = "id clinic name dob sex sexAtBirth gender pronouns mrn phone phone2 phone2Type email addr address ins insurance registration guarantor emergencyContact allergies allergiesSource dx medications vitalsLog vaccines clinicalHistory historyReview intakes screenings smsConsent smsOptOut smsConsentAt".split(" ");
const fields = {
  appointments:"id clinic patient date time type typeId provider duration mode status reason source screeners bookedAt checkInAt checkout",
  notes:"id clinic patient appointment date provider providerStaffId specialty type status s o a p chief history symptoms vitals exam screen therapy risk goals dx cpt basis mdm minutes medReview medReviewNotes providerSignature supervisorSignatures addenda reviewRequests signedBody",
  orders:"id clinic patient encounter appointment test kind priority requested destination diagnoses details indication status date createdAt orderedAt signedAt signedBy provider results notes events",
  rxOrders:"id clinic patient encounter appointment name strength dose route frequency quantity refills indication pharmacy provider date status signedAt signedBy fulfillment dispenseId medication chartMedication stockItem stockLot stockLotNumber stockExpiry stockQty stockUnit instructions notes createdAt events",
  dispenses:"id clinic patient encounter appointment date item lot name strength lotNumber expiry quantity unit dose route frequency indication notes provider at by void rxOrder medication prescriberName dispensedById dispensedByName dispensedByRole dispenseStaffConfirmed recordedBy",
  nurseNotes:"id clinic patient date time medication dose route site lot expires tolerance educated comments nurseId nurse provider status signedAt signature cosign cosignAt",
  claims:"id clinic patient appointment encounter date provider payer status type cpt dx charge pos ins member payerId note modifiers lines charges total amount balance submittedAt paidAt claimNumber",
  patientCharges:"id clinic patient appointment encounter date at description label code cpt quantity amount price total status type kind source claim dispenseId administrationId pricingSnapshot selfPay createdAt reversalNeeded void by notes",
  patientPayments:"id clinic patient charge date at amount method status reversalOf by notes",
  patientCredits:"id clinic patient charge date at amount reason kind status reversalOf by notes",
  financeDocs:"id clinic patient number type clinicName clinicAddress patientName dob guarantor issued due createdAt by lines instructions note provider",
  officeRequests:"id clinic patient date at kind type status subject title description notes reason provider medication dose category priority from to waitingFor createdAt updatedAt messages events",
  reminders:"id clinic patient title text date due status type notes appointment channel message",
  tasks:"id clinic patient title category team assignee due priority status notes description details createdAt updatedAt createdBy events completedAt",
  signRequests:"id clinic patient formId title category version kind status requestedAt requestedBy signedAt signedFormId body",
  signedForms:"id clinic patient requestId formId title category version kind body patientName patientDob signerName signerType relationship signature signedAt signedVia responses hash",
  smsLog:"id clinic patient kind at status sid"
};
const signedFields = "id date provider specialty type body documentBody dx cpt medManagementVersion medManagementRows medImported medSnapshot medCapturedAt medReview medReviewNotes historySnapshot vitalSnapshot rxSnapshot orderSnapshot dispenseSnapshot vaccineSnapshot assessmentSelections assessmentOther screeningSnapshot historicalVitals historicalVitalsText".split(" ");
// Exact top-level allowlist plus conservative nested credential filtering.
// No guarantee about embedded free text, third-party payloads or a real DRS.
const blocked = /(?:token|secret|password|passcode|credential|authorization|apikey|api_key|privatekey|private_key|signpin|pinhash|verifier|challenge|sessionid|accesskey|access_key)|^(?:pin|url|href|link|links|data|cookie|cookies|ip|userAgent|__proto__|constructor|prototype)$/i;
function clean(x, ctx, depth=0) {
  if (depth>18 || ++ctx.nodes>120000) fail(413,"Export data exceeds synthetic limits.");
  if (x===null || typeof x==="boolean" || typeof x==="number" && Number.isFinite(x)) return x;
  if (typeof x==="string") { if (Buffer.byteLength(x)>2*1024*1024) fail(413,"Export field exceeds synthetic limits."); return x; }
  if (Array.isArray(x)) return x.map(v=>clean(v,ctx,depth+1));
  if (!plain(x)) fail(422,"Invalid source data.");
  const out=Object.create(null);
  for (const [key,value] of Object.entries(x)) {
    if (blocked.test(key)) { ctx.redacted++; continue; }
    if (["patient","patientId","patient_id"].includes(key) && value!==null && value!=="" && value!==ctx.patient) fail(422,"Conflicting nested patient scope.");
    if (["clinic","clinicId","clinic_id"].includes(key) && value!==null && value!=="" && value!==ctx.clinic) fail(422,"Conflicting nested clinic scope.");
    out[key]=clean(value,ctx,depth+1);
  }
  return out;
}
function project(item, keys, ctx) {
  const out=Object.create(null);
  for (const k of keys) if (Object.hasOwn(item,k)) out[k]=clean(item[k],ctx);
  return out;
}
function sourceRow(row,coll,clinic,patient){
  if(!row||row.coll!==coll||row.clinic!==clinic||row.patient!==patient||typeof row.data!=="string")fail(422,"Invalid patient record scope.");
  let item;try{item=JSON.parse(row.data);}catch{fail(422,"Invalid patient record.");}
  if(!plain(item)||!id(item.id)||row._id!==coll+"__"+item.id||item.clinic!==clinic||
    (coll==="patients"?item.id!==patient:item.patient!==patient) || (row.rid!==undefined&&row.rid!==item.id))
    fail(422,"Invalid patient record scope.");
  return item;
}
function docMetadata(item,ctx) {
  return project(item,"id name category type size date at by source ref uploadedAt uploadedBy uploadedVia expires expiresSource deletedAt deletedBy deleteReason".split(" "),ctx);
}
const mime = new Set(["application/pdf","image/jpeg","image/png","text/plain"]);
function bytesOf(base64,type,max) {
  if(!mime.has(type)||typeof base64!=="string"||!base64||base64.length>Math.ceil(max/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(base64))return null;
  const bytes=Buffer.from(base64,"base64");
  if(!bytes.length||bytes.length>max||bytes.toString("base64")!==base64)return null;
  if(type==="application/pdf"&&(bytes.subarray(0,5).toString()!=="%PDF-"||!/%%EOF\s*$/.test(bytes.subarray(-1024).toString())))return null;
  if(type==="image/jpeg"&&(bytes.length<=4||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255||bytes.at(-2)!==255||bytes.at(-1)!==217))return null;
  if(type==="image/png"&&(bytes.length<=24||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes.subarray(-8,-4).toString()!=="IEND"))return null;
  if(type==="text/plain"){try{new TextDecoder("utf-8",{fatal:true}).decode(bytes);}catch{return null;}}
  return bytes;
}
function filePayload(bytes,type){return {contentType:type,encoding:"base64",size:bytes.length,sha256:sha(bytes),data:bytes.toString("base64")};}
function unsignedProjection(item,coll,ctx) {
  if(coll!=="notes")return project(item,fields[coll].split(" "),ctx);
  // Preserve frozen clinical text and selected snapshots separately from the
  // mutable draft. Do not export masked note content in a subadmin preview.
  const out=project(item,fields.notes.split(" ").filter(k=>k!=="signedBody"),ctx);
  if(plain(item.signedBody)){
    const frozen=item.signedBody;
    if(frozen.id!==item.id||frozen.identity?.patientId!==item.patient)fail(422,"Conflicting signed note identity.");
    out.signedBody=project(frozen,signedFields,ctx);
    out.signedBody.identity={patientId:item.patient};
  }
  return out;
}
function inventory(){
  return JSON.parse(readFileSync(new URL("../docs/ehi-source-inventory.json",import.meta.url),"utf8"));
}

async function patientPacket(clinic,patient,storage,accountBytes,inv) {
  // Check the exact directly addressed patient and then all indexed records
  // with matching scope. Never traverse a link into another chart.
  await readPreviewChart(clinic,patient,storage);
  const chartRow=await storage.get("records","patients__"+patient);
  const chart=sourceRow(chartRow,"patients",clinic,patient);
  const ctx={clinic,patient,nodes:0,redacted:0};
  const rows=await storage.query("records",[["clinic",clinic],["patient",patient]]);
  if(rows.length>EXPORT_LIMITS.recordsPerPatient)fail(413,"Patient record limit exceeded; no truncated export was generated.");
  const inventoryRows=Object.fromEntries(Object.entries(inv.records).map(([k,v])=>[k,{classification:v.classification,status:"deferred",observed:0,included:0}]));
  const records=[],attachments=[],screenings=[],issues=new Set();
  const seen=new Set();
  const addRecord=(collection,item,data)=>{
    const record={collection,id:item.id,data,sha256:sha(JSON.stringify(data))};
    accountBytes(record);records.push(record);
    inventoryRows[collection].included++;
    inventoryRows[collection].status="selected-fields";
  };
  for(const k of ["patients",...Object.keys(fields)])inventoryRows[k].status="selected-fields";
  addRecord("patients",chart,project(chart,chartFields,ctx));
  for(const r of rows.sort((a,b)=>String(a._id).localeCompare(String(b._id)))) {
    if(typeof r.coll!=="string"||!Object.hasOwn(inventoryRows,r.coll))fail(422,"Unreviewed patient record source.");
    const item=sourceRow(r,r.coll,clinic,patient);
    if(seen.has(r._id))fail(422,"Duplicate patient record.");
    seen.add(r._id);
    inventoryRows[r.coll].observed++;
    if(r.coll==="patients") {if(item.id!==patient || JSON.stringify(item)!==JSON.stringify(chart))fail(422,"Patient changed during export.");continue;}
    if(!Object.hasOwn(fields,r.coll))continue;
    if(r.coll==="notes"&&item.masked){issues.add("MASKED_NOTE_CONTENT_DEFERRED");continue;}
    addRecord(r.coll,item,unsignedProjection(item,r.coll,ctx));
  }
  if(inventoryRows.patients.observed!==1)fail(422,"Patient index is incomplete.");
  // Explicitly indexed standalone screening submissions, never access links.
  const scr=await storage.query("screeningSubmissions",[["clinic",clinic],["patient",patient]]);
  if(scr.length>EXPORT_LIMITS.recordsPerPatient)fail(413,"Screening record limit exceeded.");
  for(const r of scr.sort((a,b)=>a._id.localeCompare(b._id))){
    let s;try{s=JSON.parse(r.data);}catch{fail(422,"Malformed screening submission.");}
    if(r.clinic!==clinic||r.patient!==patient||!id(r._id)||!plain(s)||s.id!==r._id||s.patient!==patient||
      (s.clinic!==undefined&&s.clinic!==clinic)||s.appointment!==r.appointment)fail(422,"Invalid screening scope.");
    const data=project(s,"id kind version patient appointment encounter source at date review responses answers score severity result items total".split(" "),ctx);
    const exported={id:r._id,data,sha256:sha(JSON.stringify(data))};accountBytes(exported);screenings.push(exported);
  }
  const scans=await storage.query("scanIndex",[["clinic",clinic],["patient",patient]]);
  if(scans.length+list(chart.docs).length>EXPORT_LIMITS.attachmentsPerPatient)fail(413,"Attachment limit exceeded.");
  const addFile=(a)=>{accountBytes(a);attachments.push(a);};
  const attachmentIds=new Set();
  for(const d of list(chart.docs)){
    if(!plain(d)||!id(d.id)||attachmentIds.has(d.id))fail(422,"Invalid inline document identifier.");
    attachmentIds.add(d.id);
    if((d.patient!==undefined&&d.patient!==patient)||(d.clinic!==undefined&&d.clinic!==clinic))fail(422,"Invalid inline document scope.");
    const metadata=docMetadata(d,ctx), match=typeof d.data==="string"?/^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/.exec(d.data):null;
    const b=match?bytesOf(match[2],match[1],1024*1024):null;
    if(!b||Number(d.size)!==b.length){
      issues.add("INLINE_DOCUMENT_MISSING_OR_INVALID");addFile({source:"patients.docs",id:d.id,metadata,status:"missing-or-invalid"});continue;
    }
    addFile({source:"patients.docs",id:d.id,metadata,status:"included",file:filePayload(b,match[1])});
  }
  for(const r of scans.sort((a,b)=>a._id.localeCompare(b._id))){
    if(r.clinic!==clinic||r.patient!==patient||!id(r._id))fail(422,"Invalid scan scope.");
    const metadata=docMetadata({...r,id:r._id},ctx);
    if(r.deletedAt){addFile({source:"scanIndex",id:r._id,metadata,status:"deleted-tombstone"});continue;}
    const f=await storage.get("scanFiles",r._id);
    if(f&&(f._id!==r._id||(f.clinic!==undefined&&f.clinic!==clinic)||(f.patient!==undefined&&f.patient!==patient)))fail(422,"Invalid scan file scope.");
    const b=r.type==="text/plain"?null:bytesOf(f?.data,r.type,600*1024);
    if(!b||Number(r.size)!==b.length||sha(b)!==r.hash){
      issues.add("SCAN_FILE_MISSING_OR_INTEGRITY_FAILURE");addFile({source:"scanIndex",id:r._id,metadata,status:"missing-or-invalid"});continue;
    }
    addFile({source:"scanIndex",id:r._id,metadata,status:"included",file:filePayload(b,r.type)});
  }
  const serverCoverage=Object.fromEntries(Object.entries(inv.serverStores).map(([k,v])=>[k,{classification:v.classification,status:"deferred"}]));
  serverCoverage.screeningSubmissions.status="selected-fields";serverCoverage.screeningSubmissions.observed=scr.length;serverCoverage.screeningSubmissions.included=screenings.length;
  serverCoverage.scanIndex.status="indexed-patient-metadata";serverCoverage.scanIndex.observed=scans.length;
  serverCoverage.scanFiles.status="verified-indexed-files-only";serverCoverage.scanFiles.included=attachments.filter(x=>x.source==="scanIndex"&&x.status==="included").length;
  const packet={patientId:patient,records,screenings,attachments,manifest:{records:inventoryRows,serverStores:serverCoverage,
    recordCount:records.length,screeningCount:screenings.length,attachmentCount:attachments.length,credentialNamedFieldsOmitted:ctx.redacted,issues:[...issues].sort()}};
  return packet;
}

// Only invoked by the separately gated, home-clinic Subadministrator service.
// Bounded synchronous prototype: never emit a truncated or mislabeled export.
export async function buildEhiExport({clinic,patient,storage,now=()=>new Date()}){
  if(!id(clinic)||patient!==undefined&&!id(patient))fail(400,"Invalid export request.");
  const inv=inventory();
  let targets;
  if(patient!==undefined)targets=[patient];
  else {
    const patients=await storage.query("records",[["clinic",clinic],["coll","patients"]]);
    if(patients.length>EXPORT_LIMITS.patients)fail(413,"Population exceeds synthetic preview limit; no partial export generated.");
    targets=patients.map(r=>{
      if(!id(r.patient))fail(422,"Invalid patient index.");
      return sourceRow(r,"patients",clinic,r.patient).id;
    }).sort();
    if(new Set(targets).size!==targets.length)fail(422,"Duplicate patient index.");
  }
  let bytes=0;const accountBytes=x=>{bytes+=Buffer.byteLength(JSON.stringify(x));if(bytes>EXPORT_LIMITS.bytes)fail(413,"Export exceeds synthetic byte budget; no partial export generated.");};
  const packets=[];
  for(const target of targets){
    const packet=await patientPacket(clinic,target,storage,accountBytes,inv);
    accountBytes(packet.manifest);packets.push(packet);
  }
  const result={format:"edgeclinical-ehi-engineering-preview",version:1,preview:true,complete:false,
    generatedAt:now().toISOString(),clinic,scope:patient===undefined?"clinic-population":"single-patient",
    formatDocumentation:{repositoryPath:"docs/ehi-preview-format.md",publicUrl:null},
    warnings:["NOT_A_COMPLETE_EHI_EXPORT","DESIGNATED_RECORD_SET_AND_PRIVACY_REVIEW_REQUIRED","PUBLIC_FORMAT_URL_NOT_PUBLISHED","NON_SNAPSHOT_MEMORY_PREVIEW","DEFERRED_SOURCES_AND_FIELDS_NOT_INCLUDED"],
    patientCount:packets.length,patients:packets};
  if(Buffer.byteLength(JSON.stringify(result))>EXPORT_LIMITS.bytes)fail(413,"Export exceeds synthetic byte budget; no partial export generated.");
  return result;
}
