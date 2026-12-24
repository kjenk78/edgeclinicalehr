// Patient-history retrieval is separate from CSMD dispenser upload.
// No PMP Gateway specification, credentials, approved site, or production authorization
// has been supplied. Do not invent an endpoint, send PHI, or simulate a report.
import { HttpError } from "./api.mjs";
import { store } from "./store.mjs";
import crypto from "node:crypto";
const fail=(s,m)=>{throw new HttpError(s,m)};
const idOk=v=>typeof v==="string"&&/^[\w-]{1,120}$/.test(v);
const parse=r=>{try{return r?JSON.parse(r.data):null}catch{return null}};
const get=async(coll,id)=>parse(await store.get("records",coll+"__"+id));
const providerRole=s=>["Clinician","Supervisor"].includes(s?.role)||s?.role==="Subadministrator"&&s.isProvider===true;
const PROVIDER_PORTAL="https://www.tncsmd.com/";
const SETUP_PORTAL="https://connect.bamboohealth.com/";
const STATE="TN";

// The incoming session is resolved on the server; do not use a submitted provider,
// DEA, NPI, name, credential, clinic approval, access token, or patient demographics.
export async function csmdQueryApi(me,method,action,body){
  if(method!=="POST"||action!=="prepare")fail(404,"No live CSMD query interface is installed.");
  const keys=Object.keys(body&&typeof body==="object"&&!Array.isArray(body)?body:{});
  if(keys.some(k=>!["clinic","patient","encounter"].includes(k)))fail(400,"Only chart and encounter identifiers are accepted.");
  if(!idOk(body?.clinic)||!idOk(body?.patient))fail(400,"Invalid request.");
  // The organization administrator may act as the clinician record linked to their login
  // (same email, or marked "this is me" in Credentials). Otherwise an individual staff login.
  let staff=null;
  if(me?.uid&&me.kind==="admin"&&me.email){
    const mine=String(me.email).toLowerCase();
    const rows=(await store.query("records",[["clinic",body.clinic],["coll","staff"]])).map(parse).filter(Boolean);
    staff=rows.find(u=>providerRole(u)&&String(u.adminLink||"").toLowerCase()===mine)||rows.find(u=>providerRole(u)&&String(u.email||"").toLowerCase()===mine)||null;
    if(!staff)fail(403,"Link your administrator login to your clinician record first (Team \u2192 Credentials \u2192 \u201cThis clinician is me\u201d).");
  } else {
    if(!me?.uid||me.kind!=="staff"||!idOk(me.recordId)||body.clinic!==me.clinic)fail(403,"An individual clinician account in this clinic is required.");
    staff=await get("staff",me.recordId);
    if(staff&&staff.role!==me.role)staff=null;
  }
  const [clinic,patient]=await Promise.all([get("clinics",body.clinic),get("patients",body.patient)]);
  if(clinic?.csmd?.enabled===false)fail(403,"CSMD tools are turned off for this clinic.");
  if(!clinic||clinic.access?.status==="Suspended"||!staff||staff.clinic!==body.clinic||staff.access?.status==="Suspended"||!providerRole(staff))fail(403,"The authenticated account is not an active provider for this clinic.");
  if(!patient||patient.clinic!==body.clinic)fail(404,"Patient not available in this clinic.");
  let encounter="";
  if(body.encounter!==undefined&&body.encounter!==""){
    if(!idOk(body.encounter))fail(400,"Invalid encounter identifier.");
    const n=await get("notes",body.encounter);
    if(!n||n.clinic!==body.clinic||n.patient!==body.patient||n.provider!==staff.name||n.masked)fail(403,"The encounter is not assigned to this provider and patient.");
    encounter=n.id;
  }
  // Record a minimal internal event, not a successful lookup or clinician review.
  // Separate collection is not included in chart sync, patient portal or exports.
  // No full name, DOB, report contents, or credential identifiers in the event.
  const id=crypto.randomUUID(),at=new Date().toISOString();
  await store.commit([{coll:"csmdQueryAudit",id,createOnly:true,fields:{clinic:body.clinic,patient:body.patient,encounter,actor:me.uid,staff:staff.id,at,action:"Readiness checked",outcome:"Not connected — no query transmitted"}}]);
  return {status:"not-connected",state:STATE,liveQuery:false,sent:false,reviewed:false,providerPortal:PROVIDER_PORTAL,setupPortal:SETUP_PORTAL,at,message:"PMP Gateway onboarding and interface validation are pending. No CSMD request was sent. Use your own CSMD provider login for a manual report."};
}
