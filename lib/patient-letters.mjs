// Medworx-only correspondence. An authenticated staff attestation authorizes
// this fixed, practice-approved letter, not a prescription or signed encounter.
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { store } from "./store.mjs";
import { HttpError } from "./api.mjs";
const { PDFDocument, StandardFonts, rgb } = createRequire(import.meta.url)("./vendor/pdf-lib.min.cjs");

export const LETTER_SOURCE = "Generated phentermine letter";
export const LETTER_TITLE = "Prescription Medication Verification - Phentermine";
const STAFF = new Set(["Administrator","Subadministrator","Clinician","Supervisor","General supervisor","Nurse","Front desk","Billing"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const idOk = id => typeof id === "string" && /^[\w-]{1,120}$/.test(id);
const medworx = c => /^medworx\b/i.test(String(c?.name || "").trim());
const asDate = d => d.toISOString().slice(0,10);
const validDate = d => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)) && asDate(new Date(d)) === d;

// Calendar months, not 90 days. Clamp the day to the last date of the
// destination month so the confirmation range does not drift at month-end.
export function verificationRange(now, clinic) {
  let day;
  try { day = Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:clinic.scheduling?.timezone || "America/Chicago",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now).map(p=>[p.type,p.value])); }
  catch { throw new HttpError(409,"Confirm the clinic's time zone before issuing this letter."); }
  const today = day.year+"-"+day.month+"-"+day.day;
  const end = new Date(today+"T00:00:00Z"), start = new Date(end);
  start.setUTCDate(1); start.setUTCMonth(start.getUTCMonth()-3);
  const last = new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,0)).getUTCDate();
  start.setUTCDate(Math.min(end.getUTCDate(),last));
  return { start:asDate(start),today };
}
// Providers whose typed signature block can go on a letter: the clinic's active providers, by the
// name kept in the clinic's own provider list. Staff choose one; free text is never accepted.
const nameKey = s => clean(s).toLowerCase();
export async function letterProviders(clinic) {
  const staff = (await store.query("records", [["coll", "staff"], ["clinic", clinic.id]])).map(r => JSON.parse(r.data));
  const off = new Set(staff.filter(u => u.access?.status === "Suspended").map(u => nameKey(u.name))), out = new Map();
  const add = n => { const name = clean(n); if (name && name.length <= 120 && !off.has(nameKey(name)) && !out.has(nameKey(name))) out.set(nameKey(name), name); };
  for (const p of clinic.scheduling?.providers || []) if (p?.active !== false) add(p?.name);
  for (const u of staff) if (["Clinician", "Supervisor"].includes(u.role) || u.role === "Subadministrator" && u.isProvider === true) add(u.name);
  return [...out.values()].sort((a, b) => a.localeCompare(b));
}
const formatDate = d => new Intl.DateTimeFormat("en-US",{dateStyle:"long",timeZone:"UTC"}).format(new Date(d+"T00:00:00Z"));

async function scope(me, clinicId, patientId, patientAccess=false) {
  if (!idOk(clinicId)||!idOk(patientId)) throw new HttpError(400,"Choose a patient and clinic.");
  if (patientAccess) {
    if (me.kind!=="patient"||me.clinic!==clinicId||me.recordId!==patientId) throw new HttpError(403,"Access is restricted to your own released letters.");
  } else {
    if (!(me.kind==="admin"||me.kind==="staff"&&STAFF.has(me.role))) throw new HttpError(403,"An authorized staff account is required.");
    if (me.kind!=="admin"&&me.clinic!==clinicId) throw new HttpError(403,"Clinic access is restricted.");
  }
  const [c,p] = await Promise.all([store.get("records","clinics__"+clinicId),store.get("records","patients__"+patientId)]);
  if (!c||!p||p.clinic!==clinicId) throw new HttpError(404,"Patient not found in this clinic.");
  const clinic=JSON.parse(c.data), patient=JSON.parse(p.data);
  if (clinic.id!==clinicId||patient.id!==patientId||patient.clinic!==clinicId) throw new HttpError(404,"Patient not found in this clinic.");
  if (clinic.access?.status==="Suspended"||!medworx(clinic)) throw new HttpError(403,"This Medworx letter is not available at this clinic.");
  if (patientAccess&&patient.portalAccess?.status!=="Enabled") throw new HttpError(403,"Patient portal access is not enabled.");
  return {clinic,patient};
}

const clean = (s) => String(s??"").normalize("NFC").replace(/\s+/g," ").trim();
export function letterParagraphs() {
  return [
    "This letter verifies that the above-named patient has been prescribed phentermine within the past three months as part of a clinically supervised weight management program at Medworx Weight Loss.",
    "Phentermine is a prescription medication used in the management of obesity. Due to its chemical structure, it may cross-react with certain amphetamine immunoassays, potentially resulting in a presumptive positive amphetamine drug screening result.",
    "The medication was prescribed for a legitimate medical indication under the supervision of a licensed healthcare provider.",
    "If an initial amphetamine screen is positive, definitive confirmatory testing using an appropriate chromatographic mass spectrometry method (GC-MS or LC-MS/MS) is recommended to distinguish phentermine from amphetamine and other related substances.",
    "This letter is provided at the patient's request for medication verification purposes. It does not establish the cause of a particular drug test result, confirm medication adherence, or determine fitness for duty.",
    "Please contact our office if additional verification is required. Additional medical information will be released only with appropriate patient authorization or as otherwise permitted by law."
  ];
}

export async function buildLetterPdf({patient,clinic,date,signer}) {
  const doc=await PDFDocument.create(), page=doc.addPage([612,792]);
  doc.setTitle(LETTER_TITLE); doc.setCreator("EdgeClinical EHR"); doc.setProducer("EdgeClinical EHR");
  const regular=await doc.embedFont(StandardFonts.Helvetica), bold=await doc.embedFont(StandardFonts.HelveticaBold), italic=await doc.embedFont(StandardFonts.HelveticaOblique);
  const ink=rgb(.10,.18,.23), navy=rgb(.055,.23,.36), muted=rgb(.29,.36,.41);
  const x=52, width=508; let y=739;
  function write(value,{font=regular,size=11,color=ink,gap=5,leading=size*1.36}={}) {
    const s=clean(value); if(!s)return;
    // Do not silently transliterate a patient's name or other official fields.
    try {font.encodeText(s)}catch{throw new HttpError(409,"The letter contains a character this PDF font cannot represent. Contact the clinic administrator before issuing it.")}
    const lines=[];let line="";
    for(let word of s.split(" ")){
      const candidate=line?line+" "+word:word;
      if(font.widthOfTextAtSize(candidate,size)<=width){line=candidate;continue}
      if(line)lines.push(line);
      while(font.widthOfTextAtSize(word,size)>width){
        let n=word.length-1;while(n>1&&font.widthOfTextAtSize(word.slice(0,n),size)>width)n--;
        lines.push(word.slice(0,n));word=word.slice(n);
      }
      line=word;
    }
    if(line)lines.push(line);
    for(const l of lines){if(y<48)throw new HttpError(409,"The patient or clinic information is too long for this letter. Contact the clinic administrator.");page.drawText(l,{x,y,size,font,color});y-=leading;}
    y-=gap;
  }
  write("MEDWORX WEIGHT LOSS",{font:bold,size:21,color:navy,gap:2});
  write("Clinically Supervised Weight Management",{font:italic,size:11,color:muted,gap:2});
  write(clinic.address,{size:9.5,color:muted,gap:1});
  write(clinic.phone?("Phone: "+clinic.phone):"",{size:9.5,color:muted,gap:1});
  write("www.medworxweightloss.com",{size:9.5,color:muted,gap:7});
  page.drawLine({start:{x,y:y+1},end:{x:560,y:y+1},thickness:1.3,color:navy});y-=20;
  write("Date: "+formatDate(date),{size:11,gap:5});
  write("RE: Prescription Medication Verification",{font:bold,size:13,color:navy,gap:4});
  write("Patient: "+patient.name,{font:bold,size:11,gap:12});
  write("To Whom It May Concern:",{gap:8});
  for(const p of letterParagraphs())write(p,{size:10.5,gap:8});
  write("Sincerely,",{gap:3});
  // Approved typed signature block. This is not an image of a handwritten
  // signature, and explicitly identifies its delegated issuance.
  write("/s/ "+clean(signer).split(",")[0],{font:italic,size:15,color:navy,gap:1});
  write(signer,{font:bold,size:11,gap:1});
  write("Medworx Weight Loss",{size:10,gap:1});
  write("Issued by authorized Medworx staff on behalf of the provider.",{size:9,color:muted,gap:0});
  return Buffer.from(await doc.save());
}

const rowMeta = (row,patientAccess=false) => ({id:row._id, name:row.name, date:row.date, at:row.at, type:row.type, size:Number(row.size), ...(patientAccess?{}:{by:row.by,released:!!row.releasedAt})});
const isLetter = row => row?.source===LETTER_SOURCE && !row.deletedAt;
const auditWrite = (id,clinic,patient,me,msg,details={}) => {
  const at=new Date().toISOString(), entry={id,clinic,time:at,role:me.role||"Administrator",actor:me.uid,msg,...details};
  return {coll:"records",id:"audit__"+id,createOnly:true,fields:{coll:"audit",rid:id,clinic,patient,data:JSON.stringify(entry),updatedAt:at,updatedBy:me.uid}};
};
const validPortal = p => p.portalAccess?.status==="Enabled";

export async function patientLettersApi(me,method,action,query,body,now=new Date()) {
  const clinicId=method==="POST"?body?.clinic:query.get("clinic"), patientId=method==="POST"?body?.patient:query.get("patient");
  const patientAccess=me.kind==="patient";
  const {clinic,patient}=await scope(me,clinicId,patientId,patientAccess);
  if(action==="status"&&method==="GET"&&!patientAccess) return {...verificationRange(now,clinic),patient:patient.name,providers:await letterProviders(clinic),portalEnabled:validPortal(patient)};
  if(action==="list"&&method==="GET"){
    const rows=await store.query("scanIndex",[["clinic",clinicId],["patient",patientId]]);
    return {docs:rows.filter(row=>isLetter(row)&&(!patientAccess||row.releasedAt)).sort((a,b)=>b.at.localeCompare(a.at)).map(row=>rowMeta(row,patientAccess))};
  }
  if(action==="file"&&method==="GET"){
    const id=query.get("id");
    if(!UUID.test(id||""))throw new HttpError(400,"Invalid letter.");
    const row=await store.get("scanIndex",id);
    if(!isLetter(row)||row.clinic!==clinicId||row.patient!==patientId||patientAccess&&!row.releasedAt)throw new HttpError(404,"Letter not found.");
    const file=await store.get("scanFiles",id);
    if(!file)throw new HttpError(404,"Letter PDF not found.");
    return {doc:rowMeta(row,patientAccess),data:file.data};
  }
  if(patientAccess)throw new HttpError(403,"Patients cannot generate or release medication verification letters.");
  if(action!=="generate"||method!=="POST")throw new HttpError(404,"Not found.");
  if(!UUID.test(body.id||"")||body.verified!==true)throw new HttpError(400,"Confirm that the patient was prescribed phentermine within the past three months before generating the letter.");
  const {start,today}=verificationRange(now,clinic);
  if(body.rangeStart!==start||body.rangeEnd!==today)throw new HttpError(409,"The confirmation date changed. Reopen the letter and verify again.");
  const date=body.prescriptionDate||"";
  if(date&&(!validDate(date)||date<start||date>today))throw new HttpError(400,"The verified prescription date must fall within the previous three months.");
  if(body.release===true&&!validPortal(patient))throw new HttpError(409,"The patient's portal is not enabled. Generate without portal release.");
  if(!clean(patient.name))throw new HttpError(409,"A patient name is required in the chart.");
  const signer=(await letterProviders(clinic)).find(n=>typeof body.signer==="string"&&n===body.signer);
  if(!signer)throw new HttpError(400,"Choose the provider whose signature goes on this letter.");
  const id=body.id.toLowerCase(), release=body.release===true, at=now.toISOString();
  const same = row => isLetter(row)&&row.clinic===clinicId&&row.patient===patientId&&row.actor===me.uid&&row.verificationStart===start&&row.verificationEnd===today&&row.prescriptionDate===date&&row.signer===signer&&!!row.releasedAt===release;
  const prior=await store.get("scanIndex",id);
  if(prior){
    if(!same(prior))throw new HttpError(409,"This letter identifier is already in use.");
    const f=await store.get("scanFiles",id);if(!f)throw new HttpError(409,"The saved letter PDF is unavailable.");
    return {doc:rowMeta(prior),data:f.data,alreadySaved:true};
  }
  const pdf=await buildLetterPdf({patient,clinic,date:today,signer}), data=pdf.toString("base64");
  const row={clinic:clinicId,patient:patientId,category:"Miscellaneous",name:LETTER_TITLE+" "+today+".pdf",type:"application/pdf",size:String(pdf.length),date:today,at,by:me.name||me.email||me.role||"Administrator",actor:me.uid,source:LETTER_SOURCE,hash:crypto.createHash("sha256").update(pdf).digest("hex"),verificationStart:start,verificationEnd:today,prescriptionDate:date,signer,...(release?{releasedAt:at,releasedBy:me.uid}:{})};
  const audit=auditWrite("letter-"+id,clinicId,patientId,me,"Phentermine verification letter issued"+" with the signature of "+signer+(release?" and released to patient portal":"")+" · "+patientId,
    {letterId:id,verification:{attested:true,start,end:today,prescriptionDate:date||null},signer,issuer:row.by,portalReleased:release});
  try {
    await store.commit([{coll:"scanIndex",id,fields:row,createOnly:true},{coll:"scanFiles",id,fields:{data},createOnly:true},audit]);
  } catch {
    const existing=await store.get("scanIndex",id), f=existing&&await store.get("scanFiles",id);
    if(same(existing)&&f)return {doc:rowMeta(existing),data:f.data,alreadySaved:true};
    if(existing)throw new HttpError(409,"This letter identifier is already in use.");
    throw new HttpError(503,"The letter was not saved. Please retry.");
  }
  return {doc:rowMeta({...row,_id:id}),data};
}
