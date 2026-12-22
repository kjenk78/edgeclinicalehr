// Vendor-neutral draft claim foundation. Not a certified EDI serializer or official form renderer.
export const FORMATS=Object.freeze({professional:["CMS-1500","837P"],institutional:["UB-04","837I"]});
const present=v=>typeof v==="string"&&v.trim().length>0;
const date=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const npi=v=>/^\d{10}$/.test(v||"");
export function validateClaim(c){
 const errors=[];const need=(ok,path)=>{if(!ok)errors.push(path)};
 need(!!FORMATS[c?.kind],"kind");
 for(const k of ["id","clinicId"])need(present(c?.[k]),k);
 for(const k of ["firstName","lastName","address","city","state","zip"])need(present(c?.patient?.[k]),"patient."+k);
 need(date(c?.patient?.dob),"patient.dob");
 for(const k of ["payerId","memberId","relationship"])need(present(c?.coverage?.[k]),"coverage."+k);
 need(npi(c?.billingProvider?.npi),"billingProvider.npi");
 need(/^\d{9}$/.test(c?.billingProvider?.tin||""),"billingProvider.tin");
 for(const k of ["name","address","city","state","zip"])need(present(c?.billingProvider?.[k]),"billingProvider."+k);
 need(Array.isArray(c?.diagnoses)&&c.diagnoses.length>0,"diagnoses");
 need(Array.isArray(c?.lines)&&c.lines.length>0,"lines");
 for(const [i,l] of (Array.isArray(c?.lines)?c.lines:[]).entries()){
 const p="lines."+i+".";
 need(date(l.from)&&date(l.to)&&l.from<=l.to,p+"dates");
 need(Number.isSafeInteger(l.chargeCents)&&l.chargeCents>=0,p+"chargeCents");
 need(Number.isFinite(l.units)&&l.units>0,p+"units");
 if(c.kind==="professional"){
 need(/^\d{2}$/.test(l.pos||""),p+"pos");
 need(/^[A-Z0-9]{5}$/.test(l.procedure||""),p+"procedure");
 need(Array.isArray(l.diagnosisPointers)&&l.diagnosisPointers.length>0&&l.diagnosisPointers.every(x=>Number.isInteger(x)&&x>=1&&x<=(c.diagnoses?.length||0)),p+"diagnosisPointers");
 need(npi(l.renderingNpi||c.renderingProvider?.npi),p+"renderingNpi");
 }else if(c.kind==="institutional")need(/^\d{4}$/.test(l.revenueCode||""),p+"revenueCode");
 }
 if(c?.kind==="institutional"){
 need(/^\d{4}$/.test(c.facility?.typeOfBill||""),"facility.typeOfBill");
 need(date(c.facility?.statementFrom)&&date(c.facility?.statementTo)&&c.facility.statementFrom<=c.facility.statementTo,"facility.statementDates");
 need(present(c.facility?.patientStatus),"facility.patientStatus");
 }
 return errors;
}
export function draftClaim(c){
 const errors=validateClaim(c);
 if(errors.length)throw new Error("Incomplete draft: "+errors.join(", "));
 return { ...structuredClone(c),totalChargeCents:c.lines.reduce((a,l)=>a+l.chargeCents,0),status:"Draft",submissionEnabled:false };
}
export function paperFormData(input){
 const c=draftClaim(input);
 if(c.kind==="professional")return {format:"CMS-1500",draft:true,fields:{"1a":c.coverage.memberId,"2":c.patient,"3":c.patient.dob,"6":c.coverage.relationship,"21":c.diagnoses,"24":c.lines,"25":c.billingProvider.tin,"28":c.totalChargeCents,"33":c.billingProvider,"33a":c.billingProvider.npi}};
 return {format:"UB-04",draft:true,fields:{"1":c.billingProvider,"4":c.facility.typeOfBill,"5":c.billingProvider.tin,"6":[c.facility.statementFrom,c.facility.statementTo],"8":c.patient,"17":c.facility.patientStatus,"42-47":c.lines,"50":c.coverage.payerId,"56":c.billingProvider.npi,"60":c.coverage.memberId,"67":c.diagnoses}};
}
// Explicit fail-closed boundary: do not emit unvalidated X12 or transmit PHI.
export function electronicClaimDraft(input){
 const c=draftClaim(input);
 return {format:c.kind==="professional"?"837P":"837I",claim:c,transmittable:false,requires:["Licensed implementation guide and payer companion guide","Trading partner envelope and control numbers","Validated X12 serializer","Clearinghouse certification"]};
}
