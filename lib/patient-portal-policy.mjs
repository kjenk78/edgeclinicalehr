// Patient-facing projection is separate from staff access. A browser is not
// an authorization boundary; never send hidden chart contents to hide in UI.
const pick=(row,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(row||{},k)).map(k=>[k,row[k]]));
const fields=s=>s.split(" ");
const arr=v=>Array.isArray(v)?v:[];
export const PORTAL_DEFAULTS=Object.freeze({appointments:true,booking:true,intake:true,messaging:true,refills:false,pharmacy:true,summaries:true,results:true,medications:false,allergies:false,vaccines:false,vitals:false,diagnoses:false,balance:false,financeDocs:false});
export function portalAllowed(patient,clinic,key){
  if(patient?.portalAccess?.status!=="Enabled"||!clinic||!Object.hasOwn(PORTAL_DEFAULTS,key))return false;
  const choose=k=>{const o=patient.portalVisibility?.overrides?.[k];return o==="allow"?true:o==="hide"?false:typeof clinic.portalVisibility?.defaults?.[k]==="boolean"?clinic.portalVisibility.defaults[k]:PORTAL_DEFAULTS[k];};
  return choose(key)&&(key!=="refills"||choose("medications"));
}
const PATIENT=fields("id clinic name dob sex sexAtBirth gender pronouns marital phone phone2 phone2Type email address addr timeZone ins");
const VIS=patient=>({overrides:pick(patient.portalVisibility?.overrides||{},Object.keys(PORTAL_DEFAULTS)),history:[]});
const statusOnly=p=>({status:p.portalAccess?.status||"No access",history:[]});
export function projectPortalPatient(p,c){
  const allowed=k=>portalAllowed(p,c,k),out={...pick(p,PATIENT),portalAccess:statusOnly(p),portalVisibility:VIS(p)};
  // Patient-provided intake answers may prefill the next intake. Staff-only
  // clinical review and clinician-completed answers are never sent to the portal.
  out.intakes=arr(p.intakes).map(i=>{
    const base=pick(i,fields("id kind at appointment source"));
    return allowed("intake")&&["Patient portal","Secure signing link","Check-in kiosk"].includes(i.source)?{...base,...pick(i,fields("hh pc pi"))}:base;
  });
  out.screenings=allowed("appointments")?arr(p.screenings).filter(s=>!s.removedWithNote).map(s=>pick(s,fields("id kind appointment at date source"))):[];
  out.wlFollowups=arr(p.wlFollowups).map(f=>pick(f,fields("id at appointment requestId")));
  out.docs=arr(p.docs).filter(d=>d.category==="Identification").map(d=>pick(d,fields("id category date expires")));
  if(p.packetSkip)out.packetSkip=arr(p.packetSkip).filter(x=>typeof x==="string");
  if(allowed("pharmacy"))Object.assign(out,pick(p,fields("preferredPharmacy preferredPharmacyUpdatedAt")));
  if(allowed("medications"))out.medications=arr(p.medications).filter(m=>["Active","On hold"].includes(m.status)).map(m=>pick(m,fields("id name strength dose route frequency status")));
  if(allowed("allergies"))out.allergies=p.allergies||"Not documented";
  if(allowed("vaccines"))out.vaccines=arr(p.vaccines).filter(v=>!v.removedWithNote).map(v=>pick(v,fields("id name product status date")));
  if(allowed("vitals"))out.vitalsLog=arr(p.vitalsLog).map(v=>pick(v,fields("id date values")));
  if(allowed("diagnoses"))out.dx=arr(p.dx);
  return out;
}
const APPT=fields("id clinic patient date time duration provider type typeId mode status screeners");
const RELEASE=fields("id clinic patient note active text at");
const TX=fields("id clinic patient charge amount date void");
const CHARGE=fields("id clinic patient kind date amount void");
const RESULT=fields("id reported source items report tests");
const FORM=fields("id clinic patient formId title category version kind body file status requestedAt signedAt signedFormId hash followupId");
const SIGNED=fields("id clinic patient requestId formId title category version kind body file patientName patientDob signerName signerType relationship signature signedAt signedVia hash responses");
const THREAD=fields("id clinic patient team category subject status createdAt updatedAt medicationId pharmacy");
export function projectPortalThread(t){return {...pick(t,THREAD),messages:arr(t.messages).filter(m=>["Patient","Staff"].includes(m.side)).map(m=>pick(m,fields("id at side by body")))};}
export function projectPatientPortal(db,me,scheduling,busy=[]){
  const clinic=arr(db.clinics).find(c=>c.id===me.clinic),p=arr(db.patients).find(x=>x.id===me.recordId&&x.clinic===me.clinic);
  const empty=Object.fromEntries(Object.entries(db).filter(([,v])=>Array.isArray(v)).map(([k])=>[k,[]]));
  empty.settings={};
  if(!clinic||!p||p.portalAccess?.status!=="Enabled")return empty;
  const allow=k=>portalAllowed(p,clinic,k),owned=r=>r?.clinic===me.clinic&&r.patient===p.id;
  empty.patients=[projectPortalPatient(p,clinic)];
  const c={...pick(clinic,fields("id name specialty address phone colorTheme")),access:{status:"Active"},portalVisibility:{defaults:pick(clinic.portalVisibility?.defaults||{},Object.keys(PORTAL_DEFAULTS)),history:[]}};
  if(allow("booking")||allow("appointments"))c.scheduling=scheduling;
  if(allow("booking"))c.portalBusy=busy.map(a=>pick(a,fields("date time duration provider status")));
  empty.clinics=[c];
  empty.staff=arr(db.staff).filter(r=>r.clinic===me.clinic&&["Clinician","Supervisor","Subadministrator"].includes(r.role)).map(r=>pick(r,fields("id clinic name role isProvider")));
  if(allow("appointments")||allow("booking")||allow("intake"))empty.appointments=arr(db.appointments).filter(owned).map(a=>pick(a,APPT));
  if(allow("appointments"))empty.templates=arr(db.templates).filter(r=>r.clinic===me.clinic&&r.kind==="screen"); // already projected by patientScreenTemplateDocs
  if(allow("summaries")){
    const released=arr(db.portalSummaries).filter(r=>owned(r)&&r.active===true&&arr(db.notes).some(n=>owned(n)&&n.id===r.note&&n.status==="Signed"&&!n.masked));
    empty.portalSummaries=released.map(r=>pick(r,RELEASE));
    empty.notes=arr(db.notes).filter(n=>owned(n)&&released.some(r=>r.note===n.id)).map(n=>({...pick(n,fields("id clinic patient status")),restrictedSummary:true}));
  }
  if(allow("results"))empty.orders=arr(db.orders).filter(owned).map(o=>({...pick(o,fields("id clinic patient test tests kind category status date")),results:arr(o.results).filter(r=>r.release&&r.release.at).map(r=>({...pick(r,RESULT),release:pick(r.release,fields("at comment"))}))})).filter(o=>o.results.length);
  if(allow("messaging")||allow("refills"))empty.threads=arr(db.threads).filter(t=>owned(t)&&allow(t.category==="Medication refill"?"refills":"messaging")).map(projectPortalThread);
  if(allow("balance")){
    empty.patientCharges=arr(db.patientCharges).filter(owned).map(c=>pick(c,CHARGE));
    empty.patientPayments=arr(db.patientPayments).filter(owned).map(c=>pick(c,TX));
    empty.patientCredits=arr(db.patientCredits).filter(owned).map(c=>pick(c,TX));
  }
  if(allow("financeDocs")){
    empty.portalFinanceReleases=arr(db.portalFinanceReleases).filter(r=>owned(r)&&r.active===true).map(r=>pick(r,fields("id clinic patient doc active")));
    empty.financeDocs=arr(db.financeDocs).filter(r=>owned(r)&&empty.portalFinanceReleases.some(x=>x.doc===r.id)).map(d=>pick(d,fields("id clinic patient type number issued due lines clinicName clinicAddress patientName dob guarantor npi billingId phone encounter")));
  }
  // Forms sent to the patient and their own signed receipts are independent
  // of clinical-summary visibility. Withdrawn forms expose status metadata only.
  empty.signRequests=arr(db.signRequests).filter(owned).map(r=>pick(r,r.status==="Pending"||r.status==="Signed"?FORM:fields("id clinic patient formId title category version status")));
  empty.signedForms=arr(db.signedForms).filter(owned).map(r=>pick(r,SIGNED));
  return empty;
}
