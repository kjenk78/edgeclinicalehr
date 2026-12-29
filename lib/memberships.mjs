// Clinic memberships: opt-in, server-controlled, billed as patient ledger dues, never card debits.
import crypto from "node:crypto";
import { store } from "./store.mjs";
import { HttpError, readRecord, clinicTz } from "./api.mjs";
const fail=(s,m)=>{throw new HttpError(s,m)};
const idOk=x=>typeof x==="string"&&/^[\w-]{1,120}$/.test(x), hash=x=>crypto.createHash("sha256").update(x).digest("hex");
const text=(v,max)=>typeof v==="string"?v.trim().replace(/[\u0000-\u001f]/g," ").slice(0,max):"";
const iso=()=>new Date().toISOString(), day=(c,now=Date.now())=>new Intl.DateTimeFormat("en-CA",{timeZone:clinicTz(c),year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(now));
const validDay=d=>typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!isNaN(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const intervals={Monthly:1,Quarterly:3,Annual:12};
const parse=r=>r?JSON.parse(r.data):null;
const cfg0={enabled:false,autoPost:false,autoStart:"",version:0};
const cfg=async c=>({...cfg0,...parse(await store.get("membershipSettings",c))});
const row=(coll,id,clinic,data,createOnly=false)=>({coll,id,fields:{clinic,data:JSON.stringify(data)},...(createOnly?{createOnly:true}:{})});
const rec=(coll,x,me,createOnly=false)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic:x.clinic,patient:x.patient||"",data:JSON.stringify(x),updatedAt:iso(),updatedBy:me.uid||"membership"},...(createOnly?{createOnly:true}:{})});
const scopedRows=async(coll,c)=>(await store.query(coll,[["clinic",c]])).map(parse);
export function nextMembershipDate(date,anchor,interval){
 if(!validDay(date)||!Number.isInteger(anchor)||anchor<1||anchor>31||!Object.hasOwn(intervals,interval))fail(400,"Invalid membership schedule.");
 const [y,m]=date.split("-").map(Number), n=new Date(Date.UTC(y,m-1+intervals[interval],1));
 const last=new Date(Date.UTC(n.getUTCFullYear(),n.getUTCMonth()+1,0)).getUTCDate();
 n.setUTCDate(Math.min(anchor,last));return n.toISOString().slice(0,10);
}
async function scope(me,id){
 if(!idOk(id)||me.kind==="staff"&&me.clinic!==id||!["staff","admin"].includes(me.kind))fail(403,"Clinic access restricted.");
 const c=await readRecord("clinics",id);if(!c||c.item.access?.status==="Suspended")fail(404,"Clinic unavailable.");
 if(me.kind==="admin")return {clinic:{...c.item,id},manage:true};
 const s=me.recordId&&await readRecord("staff",me.recordId);
 if(!s||s.clinic!==id||s.item.access?.status==="Suspended")fail(403,"Clinic access restricted.");
 const manage=me.role==="Subadministrator";
 if(!manage&&!["Front desk","Billing"].includes(me.role)&&!(s.item.access?.grants||[]).includes("payments"))fail(403,"Membership billing access required.");
 return {clinic:{...c.item,id},manage};
}
async function patientIn(clinic,id){if(!idOk(id))fail(400,"Choose a patient.");const p=await readRecord("patients",id);if(!p||p.clinic!==clinic||p.item.mergedInto||p.item.merge?.status==="Merged"||await store.get("mergedCharts",id))fail(404,"Patient not available in this clinic.");return p.item}
async function own(coll,clinic,id){if(!idOk(id))fail(400,"Choose a record.");const r=await store.get(coll,id);if(!r||r.clinic!==clinic)fail(404,"Membership record not found.");return parse(r)}
// Every mutation commits against a unique clinic revision. The create-only audit record is a
// compare-and-set guard in the same atomic commit as the next revision, enrollment and ledger entry.
// This serializes competing enable/disable, cancellation, enrollment and billing operations.
async function mutate(me,clinic,old,patch,writes,message){
 const next={...old,...patch,version:old.version+1};
 const id="membership-"+hash(clinic+"|"+old.version).slice(0,40);
 const audit={id,clinic,role:me.role||"Membership billing",actor:me.uid||"membership",time:iso(),msg:message};
 try{await store.commit([rec("audit",audit,me,true),row("membershipSettings",clinic,clinic,next),...writes]);return next}
 catch(e){if((await cfg(clinic)).version!==old.version)fail(409,"Membership changed. Refresh and try again.");throw e}
}
function entryFor(c,e,due,me){
 const id="member-dues-"+hash(e.id+"|"+due).slice(0,40);
 return {id,clinic:c,patient:e.patient,kind:"Membership dues",description:e.planName+" membership · "+due,amount:e.amount,date:due,appointment:"",encounter:"",claim:"",createdAt:iso(),by:me.role||"Membership billing",void:null,source:"Membership management",membership:e.id,membershipPeriod:due};
}
async function postOne(me,c,s,e,today,{automatic=false}={}){
 if(!s.enabled||e.status!=="Active"||e.nextDue>today)return null;
 if(automatic&&(!s.autoPost||e.nextDue<s.autoStart||e.nextDue!==today))return null;
 await patientIn(c,e.patient);
 const charge=entryFor(c,e,e.nextDue,me),exists=await store.get("records","patientCharges__"+charge.id);
 if(exists)fail(409,"This period is already posted. Review the ledger.");
 const updated={...e,nextDue:nextMembershipDate(e.nextDue,e.anchorDay,e.interval),lastPosted:e.nextDue,postedCount:(e.postedCount||0)+1,updatedAt:iso()};
 await mutate(me,c,s,{},[rec("patientCharges",charge,me,true),row("membershipEnrollments",e.id,c,updated)],"Membership dues posted · "+e.id+" · "+e.nextDue);
 return {charge,enrollment:updated};
}
export async function membershipApi(me,method,action,query,body={},now=Date.now()){
 const b=body||{},id=method==="GET"?query.get("clinic"):b.clinic;
 const {clinic,manage}=await scope(me,id),today=day(clinic,now),s=await cfg(id);
 if(method==="GET"&&action==="status")return {enabled:s.enabled,manage};
 if(method==="GET"&&action==="list"){
   if(!s.enabled&&!manage)return {enabled:false,manage};
   const plans=await scopedRows("membershipPlans",id),enrollments=await scopedRows("membershipEnrollments",id);
   return {...s,manage,today,plans,enrollments};
 }
 if(method!=="POST")fail(404,"Not found.");
 if(action==="settings"){
   if(!manage)fail(403,"Clinic administrator access required.");
   if(typeof b.enabled!=="boolean"||typeof b.autoPost!=="boolean"||b.autoPost&&!b.enabled||b.autoPost&&b.confirmed!==true)fail(400,"Confirm automated ledger posting before enabling it.");
   return mutate(me,id,s,{enabled:b.enabled,autoPost:b.enabled&&b.autoPost,autoStart:b.autoPost?(s.autoPost?s.autoStart:today):""},[],"Membership module "+(b.enabled?"enabled":"disabled")+(b.autoPost?" · automatic dues posting":""));
 }
 if(!s.enabled)fail(403,"Memberships are disabled for this clinic.");
 if(action==="plan"){
   if(!manage)fail(403,"Clinic administrator access required.");
   const name=text(b.name,100),benefits=text(b.benefits,800);
   if(!name||!Number.isSafeInteger(b.amount)||b.amount<0||b.amount>10000000||!Object.hasOwn(intervals,b.interval))fail(400,"Enter a valid plan name, amount and billing interval.");
   const old=b.id?await own("membershipPlans",id,b.id):null;
   if(!old&&(await scopedRows("membershipPlans",id)).some(x=>x.active&&x.name.toLowerCase()===name.toLowerCase()))fail(409,"An active plan with that name already exists.");
   const p={id:old?.id||crypto.randomUUID(),clinic:id,name,benefits,amount:b.amount,interval:b.interval,active:b.active!==false,updatedAt:iso()};
   await mutate(me,id,s,{},[row("membershipPlans",p.id,id,p,!old)],"Membership plan "+(old?"updated":"created")+" · "+p.name);return p;
 }
 if(action==="enroll"){
   if(b.confirmed!==true)fail(400,"Confirm patient authorization for the selected membership terms.");
   await patientIn(id,b.patient);const p=await own("membershipPlans",id,b.plan);
   if(!p.active)fail(400,"This plan is not available for new enrollment.");
   if(!validDay(b.start)||b.start<today)fail(400,"Choose today or a future starting date.");
   if((await scopedRows("membershipEnrollments",id)).some(x=>x.patient===b.patient&&x.plan===p.id&&x.status!=="Cancelled"))fail(409,"This patient already has an active or paused enrollment for this plan.");
   const e={id:crypto.randomUUID(),clinic:id,patient:b.patient,plan:p.id,planName:p.name,benefits:p.benefits,amount:p.amount,interval:p.interval,anchorDay:Number(b.start.slice(-2)),start:b.start,nextDue:b.start,status:"Active",authorizedAt:iso(),authorizedBy:me.uid,updatedAt:iso(),postedCount:0,lastPosted:""};
   await mutate(me,id,s,{},[row("membershipEnrollments",e.id,id,e,true)],"Patient membership enrolled · "+e.id);return e;
 }
 if(action==="transition"){
   const e=await own("membershipEnrollments",id,b.id),reason=text(b.reason,300);
   if(!reason||b.confirmed!==true)fail(400,"Confirm the status change and enter a reason.");
   if(e.status==="Cancelled"||!(e.status==="Active"&&["Paused","Cancelled"].includes(b.status)||e.status==="Paused"&&["Active","Cancelled"].includes(b.status)))fail(409,"Membership status change is not available.");
   let nextDue=e.nextDue;if(b.status==="Active"){let loops=0;while(nextDue<today&&loops++<1200)nextDue=nextMembershipDate(nextDue,e.anchorDay,e.interval);if(nextDue<today)fail(409,"Enrollment needs administrator review.");}
   const u={...e,nextDue,status:b.status,updatedAt:iso(),statusReason:reason,statusBy:me.uid};
   await mutate(me,id,s,{},[row("membershipEnrollments",u.id,id,u)],"Membership "+b.status.toLowerCase()+" · "+e.id+" · "+reason);return u;
 }
 if(action==="post"){
   const e=await own("membershipEnrollments",id,b.id);
   if(b.confirmed!==true||b.due!==e.nextDue||b.amount!==e.amount)fail(409,"Confirm the exact due date and amount after refreshing.");
   if(e.status!=="Active"||e.nextDue>today)fail(409,"No active membership dues are ready to post.");
   if(e.amount===0){const u={...e,nextDue:nextMembershipDate(e.nextDue,e.anchorDay,e.interval),lastPosted:e.nextDue,updatedAt:iso()};await mutate(me,id,s,{},[row("membershipEnrollments",e.id,id,u)],"Zero-dollar membership period recorded · "+e.id);return {charge:null,enrollment:u}}
   return postOne(me,id,s,e,today);
 }
 fail(404,"Not found.");
}
// Optional daily bookkeeping only; missed past dates remain for human review, never silently back-billed.
export async function runMembershipDues(now=Date.now()){
 let posted=0,review=0;
 for(const r of await store.query("membershipSettings")){
   const c=await readRecord("clinics",r._id);if(!c||c.item.access?.status==="Suspended")continue;
   const s0=await cfg(r._id);if(!s0.enabled||!s0.autoPost)continue;
   const today=day(c.item,now),list=await scopedRows("membershipEnrollments",r._id);
   for(const e0 of list){
     if(e0.status!=="Active"||e0.nextDue>today)continue;
     if(e0.nextDue!==today||e0.amount===0){review++;continue}
     try{const s=await cfg(r._id),e=await own("membershipEnrollments",r._id,e0.id);if(await postOne({uid:"membership-scheduler",role:"Membership billing"},r._id,s,e,today,{automatic:true}))posted++}
     catch{review++}
   }
 }
 return {posted,review};
}
