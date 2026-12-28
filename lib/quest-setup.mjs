// Quest onboarding metadata only. No transport, patient data, secrets, or live activation.
import {createHash,randomUUID} from "node:crypto";
import {store} from "./store.mjs";
import {HttpError} from "./api.mjs";
const fail=(status,message)=>{throw new HttpError(status,message)};
const identifiers=["accountNumber","accountZip","requestId","vendorId","sendingApplication","sendingFacility","receivingApplication","receivingFacility"];
const fields=[...identifiers,"stage"];
const stages=["Not requested","Request submitted","Analyst assigned","Test connection issued","Certification testing","Approved (activation separate)"];
export const questRequirements=Object.freeze([
 "Confirm each clinic's Quest ordering account number and registered ZIP; secondary account status",
 "Quest EMR Vendor Initiated Request; assigned connectivity analyst, case and vendor identifier",
 "Confirm bidirectional orders/results scope, applicable interface fees, agreements and prior EHR cutover plan",
 "Obtain Quest-approved transport, message profile/version, application/facility/order identifiers and separate test/production access",
 "Load account-specific test directory and codes, specimen requirements, provider NPI, diagnosis, billing/insurance, ABN and ask-at-order-entry rules",
 "Validate fictional orders, acknowledgments, reject handling, specimen/accession correlation, identity and result revisions",
 "Prove clinical review, critical-result escalation, duplicate/reconciliation safeguards, access controls and audit logging",
 "Obtain Quest and clinic certification/signoff before enabling actual orders or result receipt"
]);
const validId=v=>typeof v==="string"&&/^[\w.-]{0,80}$/.test(v);
export async function questSetupApi(me,method,params,body){
 if(me?.kind!=="admin"||me.role!=="Administrator"||!me.uid)fail(403,"Organization administrator access required.");
 if(!["GET","POST"].includes(method))fail(405,"Method not allowed.");
 const clinic=method==="GET"?params?.get("clinic"):body?.clinic;
 if(typeof clinic!=="string"||!/^[-\w]{1,120}$/.test(clinic))fail(400,"Choose a clinic.");
 const row=await store.get("records","clinics__"+clinic);
 if(!row||row.coll!=="clinics"||row.clinic!==clinic)fail(404,"Clinic not found.");
 const c=JSON.parse(row.data);
 if(c.id!==clinic||c.access?.status==="Suspended")fail(403,"Clinic unavailable.");
 const existing=await store.get("questSetup",clinic);
 const view=x=>({clinic,clinicName:c.name,...Object.fromEntries(identifiers.map(k=>[k,x?.[k]||""])),
  stage:stages.includes(x?.stage)?x.stage:stages[0],stages,requirements:questRequirements,
  secretRef:"quest-"+createHash("sha256").update(clinic).digest("hex").slice(0,24),
  updatedAt:x?.updatedAt||"",liveConnectionAvailable:false});
 if(method==="GET")return view(existing);
 if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>!["clinic","expected",...fields].includes(k))||fields.some(k=>typeof body[k]!=="string"))fail(400,"Only non-secret Quest setup fields are accepted.");
 if(body.expected!==(existing?.updatedAt||""))fail(409,"Setup changed; reopen and try again.");
 const next=Object.fromEntries(fields.map(k=>[k,body[k].trim()]));
 // Exact account format must come from Quest; don't guess from barcode or other identifiers.
 if(next.accountNumber&&!/^[A-Za-z0-9][A-Za-z0-9-]{0,29}$/.test(next.accountNumber))fail(400,"Enter the Quest-confirmed client account number or leave it blank.");
 if(next.accountZip&&!/^\d{5}$/.test(next.accountZip))fail(400,"Enter the five-digit ZIP registered to the Quest account.");
 if(!stages.includes(next.stage)||identifiers.filter(k=>!["accountNumber","accountZip"].includes(k)).some(k=>!validId(next[k])))fail(400,"Check the non-secret vendor identifiers and onboarding stage.");
 if(next.stage!=="Not requested"&&(!next.accountNumber||!next.accountZip))fail(400,"Confirm the ordering account and registered ZIP before recording a submitted request.");
 const now=new Date().toISOString(),saved={...next,clinic,updatedAt:now,updatedBy:me.uid};
 await store.commit([{coll:"questSetup",id:clinic,fields:saved},{coll:"questSetupAudit",id:randomUUID(),createOnly:true,fields:{clinic,actor:me.uid,action:"setup updated",stage:next.stage,at:now}}]);
 return view(saved);
}
