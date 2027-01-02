// Optional clinic-owned workflows. Keep runs and waitlist separate from the
// browser-whole-record store. No clinical decision, order or booking is automated.
import crypto from "node:crypto";
import {store} from "./store.mjs";
import {HttpError,readRecord,clinicTz,patientTz} from "./api.mjs";
import HC from "../dist/preventive-care.cjs";
const fail=(s,m)=>{throw new HttpError(s,m)}, hash=s=>crypto.createHash("sha256").update(s).digest("hex").slice(0,40);
const keys=["intake","noshow","waitlist","brief","maintenance"], modes={intake:"Automatic",noshow:"Automatic",waitlist:"Review first",brief:"Draft only",maintenance:"Review first"};
const idOk=s=>typeof s==="string"&&/^[\w-]{1,120}$/.test(s), iso=n=>new Date(n).toISOString(), day=(n,tz)=>new Intl.DateTimeFormat("en-CA",{timeZone:tz,year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(n));
const hour=(n,tz)=>+new Intl.DateTimeFormat("en-US",{timeZone:tz,hourCycle:"h23",hour:"2-digit"}).format(new Date(n));
const dateOk=HC.date, list=v=>Array.isArray(v)?v:[], parse=r=>r?JSON.parse(r.data):null;
const short=(s,n=250)=>String(s||"").replace(/[\u0000-\u001f]/g," ").slice(0,n);
const open=a=>a?.patient&&![ "Cancelled","No show","Completed","Checked in","In room"].includes(a.status);
const livePat=p=>p&&!p.mergedInto&&p.merge?.status!=="Merged"&&!["Inactive","Deceased","Archived","Dismissed"].includes(p.status);
export function automationConfig(value={}){
 return {enabled:value.enabled===true,revision:Number.isInteger(value.revision)?value.revision:0,rules:Object.fromEntries(keys.map(k=>[k,{enabled:value.rules?.[k]?.enabled===true,since:value.rules?.[k]?.since||"",hours:k==="intake"?([24,48].includes(value.rules?.[k]?.hours)?value.rules[k].hours:48):k==="noshow"?([2,4,24].includes(value.rules?.[k]?.hours)?value.rules[k].hours:2):0,channel:k==="intake"||k==="noshow"?(["email","text","both"].includes(value.rules?.[k]?.channel)?value.rules[k].channel:"email"):"",mode:modes[k]}]))};
}
export async function clinicAutomationConfig(c){return automationConfig(parse(await store.get("clinicAutomationSettings",c))||{})}
const enabled=(s,k)=>s.enabled&&s.rules[k].enabled;
const after=(s,k,at)=>Number.isFinite(Date.parse(at))&&at>=s.rules[k].since;
const row=(coll,id,clinic,data,extra={})=>({coll,id,fields:{clinic,data:JSON.stringify(data),...(data.patient?{patient:data.patient}:{}),...(data.appointment?{appointment:data.appointment}:{})},...extra});
const rows=async(coll,c)=>(await store.query(coll,[["clinic",c]])).map(parse);
const records=async(coll,c,p)=>(await store.query("records",[["coll",coll],["clinic",c],...(p?[["patient",p]]:[])])).map(parse);
async function scope(me,c){
 if(!idOk(c)||!["admin","staff"].includes(me.kind)||me.kind==="staff"&&me.clinic!==c)fail(403,"Clinic access restricted.");
 const clinic=(await readRecord("clinics",c))?.item;if(!clinic||clinic.access?.status==="Suspended")fail(404,"Clinic unavailable.");
 if(me.kind==="admin")return {clinic,manage:true,clinical:true,scheduling:true};
 const staff=me.recordId&&await readRecord("staff",me.recordId);
 if(!staff||staff.clinic!==c||staff.item.access?.status==="Suspended")fail(403,"Clinic access restricted.");
 const manage=me.role==="Subadministrator",clinical=["Clinician","Supervisor"].includes(me.role)||manage&&me.isProvider===true;
 const scheduling=manage||me.role==="Front desk"||clinical||list(staff.item.access?.grants).includes("schedule");
 return {clinic,manage,clinical,scheduling};
}
const canRun=(s,r)=>["brief","maintenance"].includes(r.kind)?s.clinical:s.scheduling;
async function patient(c,id){const p=idOk(id)&&await readRecord("patients",id);if(!p||p.clinic!==c||!livePat(p.item)||await store.get("mergedCharts",id))fail(404,"Patient unavailable.");return p.item}
const keyFor=(c,k,subject)=>"automation-"+hash(c+"|"+k+"|"+subject);
function stamp(n){return iso(n)}
export function appointmentUtc(a,tz){
 if(!dateOk(a?.date)||!/^\d\d:\d\d$/.test(a?.time||""))return NaN;
 const guess=Date.parse(a.date+"T"+a.time+":00Z");if(!Number.isFinite(guess))return NaN;
 const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:tz,hourCycle:"h23",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"}).formatToParts(new Date(guess)).map(x=>[x.type,x.value]));
 return guess-(Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute)-guess);
}
export function stampAutomationStatus(item,prior,now){
 delete item.automationStatusAt;
 if(item.status===prior?.status){if(prior.automationStatusAt)item.automationStatusAt=prior.automationStatusAt;return}
 if(prior&&["Cancelled","No show"].includes(item.status))item.automationStatusAt=now;
}
const occurrence=a=>[a.id,a.date,a.time,a.provider,a.typeId,a.mode].join("|");
const title={intake:"Incomplete intake follow-up",noshow:"No-show follow-up",waitlist:"Cancellation opening",brief:"Pre-visit chart summary",maintenance:"Health maintenance outreach"};
const active=r=>["Review","Sending","Follow-up"].includes(r.status);
const pendingRun=(c,k,subject,pid,a,now,details={})=>({id:keyFor(c,k,subject),clinic:c,kind:k,patient:pid||"",appointment:a?.id||"",occurrence:a?occurrence(a):"",title:title[k],status:"Review",date:day(now,"UTC"),at:iso(now),...details});
async function claim(r){try{await store.commit([row("clinicAutomationRuns",r.id,r.clinic,r,{createOnly:true})]);return true}catch(e){if(await store.get("clinicAutomationRuns",r.id))return false;throw e}}
async function updateRun(r,patch){const v=await store.getVersioned("clinicAutomationRuns",r.id);if(!v)return;const old=parse(v.row);if(old.status!==r.status)return;await store.commit([row("clinicAutomationRuns",r.id,r.clinic,{...old,...patch},{ifVersion:v.version})])}
async function runRecord(c,id){if(!idOk(id))fail(400,"Invalid run.");const r=parse(await store.get("clinicAutomationRuns",id));if(!r||r.clinic!==c)fail(404,"Run not found.");return r}
export function buildBrief(p,a,notes,orders,forms,c,now){
 const date=day(now,clinicTz(c)), last=list(p.intakes).slice().sort((x,y)=>String(y.at).localeCompare(String(x.at)))[0];
 const med=list(p.medications).filter(x=>x.status==="Active").slice(0,15).map(x=>[short(x.name,100),short(x.dose||x.strength,60)].filter(Boolean).join(" "));
 const prior=notes.filter(n=>!n.masked&&(n.providerSignature||n.signedBody||n.status==="Signed")).sort((x,y)=>String(y.date).localeCompare(String(x.date)))[0];
 const tests=orders.filter(o=>["Result available","Reviewed"].includes(o.status)).sort((x,y)=>String(y.date||y.requested).localeCompare(String(x.date||x.requested))).slice(0,5).map(o=>({name:short(o.test||o.name,100),date:short(o.results?.at(-1)?.reported||o.date||o.requested,30),status:o.status}));
 const actions=notes.filter(n=>!n.masked&&n.signedBody).flatMap(n=>Object.values(n.signedBody.preventiveCareActions||{}));
 const due=HC.encounterRows(c.preventiveCare,p,date,{orders,vaccines:p.vaccines,signedActions:actions}).filter(r=>r.status==="Due").map(r=>r.name);
 return {patient:p.id,appointment:a.id,name:short(p.name),date:a.date,time:a.time,type:short(a.type),generatedAt:iso(now),intake:last?{at:last.at,reviewed:!!last.review}:null,pendingForms:forms.filter(f=>f.status==="Pending").length,allergies:short(p.allergies||"Not documented"),medications:med,prior:prior?{date:prior.date,type:short(prior.type),provider:short(prior.provider)}:null,results:tests,maintenance:due,source:"Current chart records — verify before use"};
}
export async function automationApi(me,method,action,q,body,now=Date.now(),deps={}){
 const b=body||{},c=method==="GET"?q.get("clinic"):b.clinic,s=await scope(me,c),cfg=await clinicAutomationConfig(c);
 if(method==="GET"&&action==="list"){
  const runs=(await rows("clinicAutomationRuns",c)).filter(r=>canRun(s,r)).sort((a,b)=>b.at.localeCompare(a.at));
  return {config:cfg,manage:s.manage,clinical:s.clinical,scheduling:s.scheduling,delivery:process.env.EDGE_CLINIC_AUTOMATIONS_DELIVERY==="true",runs:runs.filter(r=>active(r)&&enabled(cfg,r.kind)).slice(0,300),history:s.manage?runs.filter(r=>!active(r)).slice(0,100).map(({id,kind,status,at})=>({id,kind,status,at})):[],waitlist:s.scheduling&&enabled(cfg,"waitlist")?await rows("clinicAutomationWaitlist",c):[]};
 }
 if(method==="POST"&&action==="settings"){
  if(!s.manage)fail(403,"Clinic administrator access required.");
  if(typeof b.enabled!=="boolean"||!b.rules||keys.some(k=>typeof b.rules[k]?.enabled!=="boolean")||!Number.isInteger(b.revision))fail(400,"Invalid clinic automation settings.");
  const v=await store.getVersioned("clinicAutomationSettings",c),old=automationConfig(parse(v?.row)||{});
  if(old.revision!==b.revision)fail(409,"Settings changed. Refresh.");
  const next=automationConfig({...b,revision:old.revision+1});
  for(const k of keys)next.rules[k].since=enabled(next,k)?enabled(old,k)?old.rules[k].since:iso(now):"";
  await store.commit([row("clinicAutomationSettings",c,c,next,v?{ifVersion:v.version}:{createOnly:true})]);return next;
 }
 if(method==="POST"&&action==="waitlist"){
  if(!s.scheduling||!enabled(cfg,"waitlist"))fail(403,"Waitlist not available.");
  if(b.confirmed!==true)fail(400,"Confirm the patient requested a waitlist opening.");
  const p=await patient(c,b.patient),types=list(s.clinic.scheduling?.types);
  if(!types.some(t=>t.id===b.typeId&&t.active!==false)||!dateOk(b.from)||!dateOk(b.until)||b.from>b.until||b.until<day(now,clinicTz(s.clinic))||!["In person","Telehealth"].includes(b.mode))fail(400,"Choose a valid visit type, date range and modality.");
  const id=keyFor(c,"waitlist-entry",[p.id,b.typeId,b.mode].join("|")),r={id,clinic:c,patient:p.id,typeId:b.typeId,mode:b.mode,from:b.from,until:b.until,active:b.active!==false,at:iso(now),by:me.uid};
  await store.commit([row("clinicAutomationWaitlist",id,c,r)]);return r;
 }
 if(method==="POST"&&action==="remove-waitlist"){
  if(!s.scheduling)fail(403,"Scheduling access required.");const r=parse(await store.get("clinicAutomationWaitlist",String(b.id||"")));if(!r||r.clinic!==c)fail(404,"Waitlist entry not found.");await store.commit([row("clinicAutomationWaitlist",r.id,c,{...r,active:false})]);return {ok:true};
 }
 const r=await runRecord(c,method==="GET"?q.get("id"):b.id);
 if(!enabled(cfg,r.kind)||!canRun(s,r))fail(403,"Automation access restricted.");
 if(method==="GET"&&action==="detail"){
  if(r.kind==="brief"){const p=await patient(c,r.patient),a=(await readRecord("appointments",r.appointment))?.item;if(!a||a.clinic!==c||a.patient!==p.id||occurrence(a)!==r.occurrence||!open(a))fail(409,"Appointment changed. Open the chart.");
   return {...r,brief:buildBrief(p,a,await records("notes",c,p.id),await records("orders",c,p.id),await records("signRequests",c,p.id),s.clinic,now)};
  }
  if(r.kind==="waitlist"){
   const a=(await readRecord("appointments",r.appointment))?.item;
   const candidates=a?.clinic===c&&a.status==="Cancelled"&&occurrence(a)===r.occurrence&&await deps.slotAvailable?.(s.clinic,a,now)?await matchingWaitlist(c,a,now):[];
   return {...r,slot:candidates.length?{date:a.date,time:a.time,type:a.type,provider:a.provider}:null,candidates};
  }
  if(r.kind==="maintenance"){const p=await patient(c,r.patient);return {...r,gaps:await careGaps(s.clinic,p,now)}}
  return r;
 }
 if(method==="POST"&&action==="outreach"){
  if(!["waitlist","maintenance"].includes(r.kind)||r.status!=="Review"||r.outreachAttempted||b.confirmed!==true||!["email","text","both"].includes(b.channel))fail(409,"Confirm a new outreach action.");
  let p,a;
  if(r.kind==="waitlist"){
   a=(await readRecord("appointments",r.appointment))?.item;
   if(!a||a.clinic!==c||a.status!=="Cancelled"||occurrence(a)!==r.occurrence||!await deps.slotAvailable?.(s.clinic,a,now))fail(409,"The opening is no longer available.");
   const candidates=await matchingWaitlist(c,a,now);if(!candidates.some(x=>x.patient===b.patient))fail(409,"Patient no longer matches the waiting list.");
   p=await patient(c,b.patient);
  }else{p=await patient(c,r.patient);if(!(await careGaps(s.clinic,p,now)).length)fail(409,"No confirmed care gaps remain.");}
  const v=await store.getVersioned("clinicAutomationRuns",r.id),latest=parse(v?.row);
  if(!latest||latest.status!=="Review"||latest.outreachAttempted)fail(409,"Another staff member already handled this.");
  const claimed={...latest,status:"Sending",outreachAttempted:true,approvedAt:iso(now),approvedBy:me.uid};
  try{await store.commit([row("clinicAutomationRuns",r.id,c,claimed,{ifVersion:v.version})])}catch{fail(409,"Another staff member already handled this.")}
  try{
   const freshCfg=await clinicAutomationConfig(c);if(!enabled(freshCfg,r.kind)||freshCfg.revision!==cfg.revision)throw new Error("settings changed");
   if(r.kind==="waitlist"){const current=(await readRecord("appointments",r.appointment))?.item;if(!current||current.status!=="Cancelled"||occurrence(current)!==r.occurrence||!await deps.slotAvailable?.(s.clinic,current,now)||!(await matchingWaitlist(c,current,now)).some(x=>x.patient===p.id))throw new Error("slot changed");}
   if(r.kind==="maintenance"&&!(await careGaps(s.clinic,await patient(c,p.id),now)).length)throw new Error("care gap resolved");
   const result=await deps.deliver?.(r.kind,s.clinic,p,a,b.channel);
   await updateRun(claimed,{status:result?.sent&&!result.partial?"Completed":"Follow-up",outcome:result?.sent?"Outreach accepted; verify booking separately":"Delivery unavailable or uncertain; review before contacting"});
  }catch{await updateRun(claimed,{status:"Follow-up",outcome:"Delivery uncertain; verify before retrying"});}
  return {ok:true};
 }
 if(method==="POST"&&action==="resolve"){
  if(!active(r)||r.status==="Sending"||b.confirmed!==true)fail(409,"Review and confirm the action.");await updateRun(r,{status:"Completed",resolvedAt:iso(now),resolvedBy:me.uid,outcome:short(b.outcome||"Reviewed",200)});return {ok:true};
 }
 fail(404,"Not found.");
}
async function matchingWaitlist(c,a,now){
 const tz=clinicTz((await readRecord("clinics",c))?.item);
 if(appointmentUtc(a,tz)<=now)return [];
 const apps=await records("appointments",c),result=[];
 for(const w of await rows("clinicAutomationWaitlist",c)){
  if(!w.active||w.typeId!==a.typeId||w.mode!==a.mode||w.patient===a.patient||w.from>a.date||w.until<a.date||apps.some(x=>x.patient===w.patient&&open(x)&&x.date===a.date))continue;
  try{const p=await patient(c,w.patient);result.push({id:w.id,patient:p.id,name:short(p.name),requestedAt:w.at})}catch{}
 }
 return result.sort((a,b)=>a.requestedAt.localeCompare(b.requestedAt)).slice(0,30);
}
async function careGaps(c,p,now,preloaded){
 const notes=(preloaded?.notes||await records("notes",c.id,p.id)).filter(n=>n.patient===p.id&&!n.masked&&n.signedBody);
 const orders=(preloaded?.orders||await records("orders",c.id,p.id)).filter(o=>o.patient===p.id);
 return HC.encounterRows(c.preventiveCare,p,day(now,clinicTz(c)),{orders,vaccines:p.vaccines,signedActions:notes.flatMap(n=>Object.values(n.signedBody.preventiveCareActions||{}))}).filter(r=>r.status==="Due"&&r.history?.eligibility==="Eligible").map(r=>({id:r.id,name:r.name}));
}
function alreadyRebooked(apps,a,now,tz){return apps.some(x=>x.id!==a.id&&x.patient===a.patient&&(open(x)&&appointmentUtc(x,tz)>now||["Checked in","In room","Completed"].includes(x.status)&&appointmentUtc(x,tz)>=Date.parse(a.automationStatusAt||"")))}
async function deliver(r,c,p,a,cfg,deps,now){
 if(!await claim({...r,status:"Sending"}))return;
 const current=await clinicAutomationConfig(c.id),clinic=(await readRecord("clinics",c.id))?.item,appt=(await readRecord("appointments",a.id))?.item;
 const stored={...r,status:"Sending"};
 if(!clinic||clinic.access?.status==="Suspended"||!enabled(current,r.kind)||current.revision!==cfg.revision||!appt||appt.clinic!==c.id||appt.patient!==p.id||occurrence(appt)!==r.occurrence||r.kind==="noshow"&&(appt.status!=="No show"||appt.automationStatusAt!==a.automationStatusAt)||r.kind==="intake"&&!open(appt)){await updateRun(stored,{status:"Skipped",outcome:"Configuration or appointment changed"});return}
 try{
  const fresh=await patient(c.id,p.id);
  if(r.kind==="noshow"&&alreadyRebooked(await records("appointments",c.id),a,now,clinicTz(c))){await updateRun(stored,{status:"Skipped",outcome:"Patient rebooked"});return}
  let result=await deps.deliver?.(r.kind,clinic,fresh,appt,current.rules[r.kind].channel);
  if(result?.sent)await updateRun(stored,{status:r.kind==="noshow"?"Waiting":"Completed",outcome:result.partial?"Some channels require review":"Message accepted",sentAt:iso(now),...(result.partial?{status:"Follow-up"}:{})});
  else await updateRun(stored,{status:result?.complete?"Skipped":"Follow-up",outcome:result?.complete?"Intake already complete":"Delivery unavailable; staff review"});
 }catch{await updateRun(stored,{status:"Follow-up",outcome:"Delivery uncertain; verify before contacting again"});}
}
export async function runClinicAutomations(deps={},now=Date.now()){
 let created=0,scanned=0;const clinics=(await store.query("records",[["coll","clinics"]])).map(parse);
 for(const c of clinics){
  if(c.access?.status==="Suspended")continue;const cfg=await clinicAutomationConfig(c.id);if(!cfg.enabled)continue;
  const tz=clinicTz(c),today=day(now,tz),apps=await records("appointments",c.id),patients=(await records("patients",c.id)).filter(livePat),pMap=new Map(patients.map(p=>[p.id,p]));
  for(const a of apps){
   const p=pMap.get(a.patient),start=appointmentUtc(a,tz);if(!p||!Number.isFinite(start))continue;
   if(enabled(cfg,"intake")&&open(a)&&start>now+2*3600e3&&start-now<=cfg.rules.intake.hours*3600e3&&hour(now,patientTz(p,c))>=8&&hour(now,patientTz(p,c))<20&&await deps.intakeDue?.(c,p,a)){
    const r=pendingRun(c.id,"intake",occurrence(a),p.id,a,now);if(!await store.get("clinicAutomationRuns",r.id)){await deliver(r,c,p,a,cfg,deps,now);created++}
   }
   if(enabled(cfg,"noshow")&&a.status==="No show"&&after(cfg,"noshow",a.automationStatusAt)&&now>=Date.parse(a.automationStatusAt)+cfg.rules.noshow.hours*3600e3&&now-Date.parse(a.automationStatusAt)<7*864e5&&!alreadyRebooked(apps,a,now,tz)&&hour(now,patientTz(p,c))>=8&&hour(now,patientTz(p,c))<20){
    const r=pendingRun(c.id,"noshow",occurrence(a)+"|"+a.automationStatusAt,p.id,a,now),old=parse(await store.get("clinicAutomationRuns",r.id));
    if(!old){await deliver(r,c,p,a,cfg,deps,now);created++}
    else if(old.status==="Waiting"&&now-Date.parse(old.sentAt)>=24*3600e3)await updateRun(old,{status:"Follow-up",outcome:"No replacement visit booked; review rescheduling"});
   }
   if(enabled(cfg,"waitlist")&&a.status==="Cancelled"&&after(cfg,"waitlist",a.automationStatusAt)&&start>now&&await deps.slotAvailable?.(c,a,now)){
    const candidates=await matchingWaitlist(c.id,a,now);if(candidates.length&&await claim(pendingRun(c.id,"waitlist",occurrence(a)+"|"+a.automationStatusAt,"",a,now,{outcome:"Matching patients requested openings"})))created++;
   }
   if(enabled(cfg,"brief")&&open(a)&&a.date===today&&start>now&&hour(now,tz)>=6&&await claim(pendingRun(c.id,"brief",occurrence(a),p.id,a,now)))created++;
  }
  if(enabled(cfg,"maintenance")&&c.preventiveCare?.enabled&&new Date(today+"T12:00:00Z").getUTCDay()===1&&hour(now,tz)>=8){
   const prior=(await rows("clinicAutomationRuns",c.id)).filter(r=>r.kind==="maintenance"),preloaded={notes:await records("notes",c.id),orders:await records("orders",c.id)};
   for(const p of patients){if(prior.some(r=>r.patient===p.id&&(active(r)||now-Date.parse(r.at)<30*864e5)))continue;if((await careGaps(c,p,now,preloaded)).length&&await claim(pendingRun(c.id,"maintenance",p.id+"|"+today,p.id,null,now)))created++}
  }
  // Resolve stale open runs without touching the underlying chart or appointment.
  for(const r of await rows("clinicAutomationRuns",c.id)){
   const a=apps.find(x=>x.id===r.appointment);
   if(r.status==="Sending"&&now-Date.parse(r.at)>3600e3)await updateRun(r,{status:"Follow-up",outcome:"Previous delivery state unknown; check logs"});
   else if(active(r)||r.status==="Waiting"){
    if(!enabled(cfg,r.kind)||r.patient&&!pMap.has(r.patient)||r.appointment&&(!a||occurrence(a)!==r.occurrence)||r.kind==="noshow"&&(a?.status!=="No show"||alreadyRebooked(apps,a,now,tz))||["brief","intake"].includes(r.kind)&&!open(a)||r.kind==="waitlist"&&(a?.status!=="Cancelled"||appointmentUtc(a,tz)<=now||!await deps.slotAvailable?.(c,a,now)))await updateRun(r,{status:"Skipped",outcome:"No longer actionable"});
   }
  }
  scanned++;
 }
 return {clinics:scanned,created};
}
