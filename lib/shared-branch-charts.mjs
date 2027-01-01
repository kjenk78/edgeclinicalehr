// Opt-in cross-site linking. All source clinical and finance records remain at their originating clinic.
// Never add another clinic's data to the normal workspace or patient portal payload.
import crypto from "node:crypto";
import {store} from "./store.mjs";
import {HttpError,readRecord} from "./api.mjs";
import {staffReadPolicy,lockedNote} from "./staff-read-access.mjs";
import {recordDisclosure} from "./privacy-audit.mjs";
const SETTINGS="sharedBranchSettings", LINKS="sharedBranchPatientLinks", SITES="sharedBranchPatientSites", PRESENCE="sharedBranchPresence", LOCKS="sharedBranchEncounterLocks";
const fail=(s,m)=>{throw new HttpError(s,m)}, idOk=x=>typeof x==="string"&&/^[\w-]{1,120}$/.test(x), hash=x=>crypto.createHash("sha256").update(x).digest("hex").slice(0,48);
const uuid=()=>crypto.randomUUID(), iso=()=>new Date().toISOString(), list=x=>Array.isArray(x)?x:[], str=(x,n=1000)=>typeof x==="string"?x.slice(0,n):"", norm=x=>String(x||"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
const active=c=>c&&c.access?.status!=="Suspended";
const data=r=>r?JSON.parse(r.data):null;
const siteKey=(group,identity,clinic)=>hash(group+"|"+identity+"|"+clinic);
const withoutId=({_id,...r})=>r;
const versioned=(coll,id,v,fields)=>({coll,id,fields,...(v?{ifVersion:v.version}:{createOnly:true})});
const audit=(me,action,clinic,patient="",target="")=>recordDisclosure(me,action,{clinic,patient,target});
const row=(coll,x,me)=>({coll:"records",id:coll+"__"+x.id,createOnly:true,fields:{coll,rid:x.id,clinic:x.clinic,patient:coll==="patients"?x.id:"",data:JSON.stringify(x),updatedAt:iso(),updatedBy:me.uid}});
const auditRow=(me,clinic,msg)=>row("audit",{id:"shared-"+uuid(),clinic,role:me.role||"Administrator",time:iso(),actor:me.uid,msg},me);
async function current(me,clinic){
 if(!idOk(clinic)||!["admin","staff"].includes(me.kind)||me.kind==="staff"&&me.clinic!==clinic)fail(403,"Clinic access restricted.");
 const c=await readRecord("clinics",clinic);if(!active(c?.item))fail(404,"Clinic unavailable.");
 let grants=new Set(),policy=null;
 if(me.kind==="staff"){
   const r=me.recordId&&await readRecord("staff",me.recordId);if(!r||r.clinic!==clinic||!active(r.item))fail(403,"Staff access restricted.");
   policy=staffReadPolicy(me,r.item.access||{});grants=policy.grants;
 }
 const admin=me.kind==="admin",search=admin||grants.has("branchsearch"),clinical=admin||grants.has("branchrecords")&&policy?.chart;
 const register=admin||policy?.contactWrite&&(["Subadministrator","Front desk","Nurse","Clinician"].includes(me.role)||grants.has("registration"));
 const group=(await store.get("branchLinks",clinic))?.group||"";
 const g=group&&await store.get("branchGroups",group);
 return {clinic,c:c.item,group:g?group:"",groupName:g?.name||"",admin,search,clinical,register,policy};
}
async function config(ctx){
 if(!ctx.group)return {enabled:false,participants:[],version:null};
 const v=await store.getVersioned(SETTINGS,ctx.group),s=data(v?.row)||{enabled:false,participants:[]};
 const members=await store.query("branchLinks",[["group",ctx.group]]),participants=[];
 for(const r of members){
   if(!list(s.participants).includes(r._id))continue;
   const c=await readRecord("clinics",r._id);if(active(c?.item))participants.push({id:r._id,name:c.item.name||"Clinic"});
 }
 return {enabled:s.enabled===true&&participants.length>=2&&participants.some(x=>x.id===ctx.clinic),participants,raw:s,version:v,members};
}
async function pt(clinic,id,{allowInactive=false}={}){
 if(!idOk(id))fail(400,"Choose a patient.");
 const p=await readRecord("patients",id);
 if(!p||p.clinic!==clinic||p.item.clinic!==clinic||!allowInactive&&p.item.status==="Inactive"||await store.get("mergedCharts",id))fail(404,"Patient not available.");
 return p.item;
}
async function linkFor(group,clinic,patient){
 const l=await store.get(LINKS,patient);if(!l||l.group!==group||l.clinic!==clinic)return null;
 const s=await store.get(SITES,siteKey(group,l.identity,clinic));
 return s?.patient===patient?l:null;
}
const phoneLast=p=>String(p.phone||"").replace(/\D/g,"").slice(-4);
const demo=(p,clinic)=>({id:p.id,name:str(p.name,160),dob:str(p.dob,10),phoneLast:phoneLast(p),clinic});
const dayOk=d=>typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!isNaN(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const exact=(a,b)=>dayOk(a.dob)&&a.dob===b.dob&&norm(a.name)&&norm(a.name)===norm(b.name);
const limited=(rows,n)=>list(rows).slice(0,n);
function restricted(x){
 return !!(x?.masked||x?.restricted||x?.sensitive||x?.confidential||x?.part2||x?.restrictedSharing||x?.sharingRestricted||x?.psychotherapyNote||/psychotherapy|substance use disorder|42\s*cfr|part\s*2/i.test([x?.type,x?.specialty,x?.category,x?.kind].join(" ")));
}
async function linkedSites(ctx,s,l){
 if(!l)return [];
 const out=[];
 for(const c of s.participants){
   const alias=await store.get(SITES,siteKey(ctx.group,l.identity,c.id));if(!alias)continue;
   try{const p=await pt(c.id,alias.patient,{allowInactive:true});if(await linkFor(ctx.group,c.id,p.id))out.push({site:c,p})}catch{}
 }
 return out;
}
function noteSafe(n){return lockedNote(n)&&n.signedBody&&n.providerSignature&&!restricted(n)&&!restricted(n.signedBody)&&!["Pending review","Returned"].includes(n.status)}
async function clinicalHistory(ctx,s,l,me){
 const locations=[];
 for(const {site,p} of await linkedSites(ctx,s,l)){
   if(site.id===ctx.clinic||restricted(p))continue;
   const rows=await store.query("records",[["clinic",site.id],["patient",p.id]]);
   const notes=rows.filter(r=>r.coll==="notes").map(data).filter(noteSafe).sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,30).map(n=>({id:n.id,date:str(n.signedBody.date||n.date,20),type:str(n.signedBody.type||n.type,120),provider:str(n.signedBody.provider||n.provider,160)}));
   const orders=rows.filter(r=>r.coll==="orders").map(data).filter(o=>!restricted(o)&&o.status!=="Draft"&&o.status!=="Cancelled").flatMap(o=>limited(o.results,24).filter(r=>!restricted(r)).map(r=>({test:str(Array.isArray(r.tests)&&r.tests.length?r.tests.join("; "):o.test,400),date:str(r.reported,20),source:str(r.source,200),report:str(r.report,4000),items:limited(r.items,40).map(i=>({test:str(i.test,100),value:str(i.value,150),units:str(i.units,40),range:str(i.range,100),flag:str(i.flag,40)}))}))).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,30);
   const meds=limited(p.medications,100).filter(m=>!restricted(m)).map(m=>({name:str(m.name,200),strength:str(m.strength,100),dose:str(m.dose,100),route:str(m.route,60),frequency:str(m.frequency,120),status:str(m.status,60),source:str(m.source,100)}));
   const dx=limited(p.dx,100).filter(d=>!restricted(d)).map(d=>Array.isArray(d)?[str(d[0],40),str(d[1],200)]:[str(d.code,40),str(d.name||d.description,200)]);
   await audit(me,"shared-branch-clinical-history",site.id,p.id,l.identity);
   locations.push({clinic:site.id,clinicName:site.name,patient:p.id,allergies:str(p.allergies,4000),medications:meds,diagnoses:dx,results:orders,notes});
 }
 return locations;
}
const leaseOwner=(me,tab)=>hash(me.uid+"|"+tab);
const ttl=90000;
const isTab=t=>typeof t==="string"&&/^[a-f0-9-]{36}$/i.test(t);
async function leaseWrite(me,clinic,pid,note,tab,now=Date.now()){
 if(!isTab(tab))fail(409,"Reload this chart to start a secure editing session.");
 const v=await store.getVersioned(LOCKS,note),owner=leaseOwner(me,tab);
 if(v&&v.row.clinic!==clinic||v&&v.row.patient!==pid)fail(403,"Encounter scope mismatch.");
 if(v&&Number(v.row.expires)>now&&v.row.owner!==owner)fail(409,"Another session is editing this encounter. Reopen after it closes.");
 return versioned(LOCKS,note,v,{clinic,patient:pid,owner,expires:String(now+ttl)});
}
// Included in the same atomic records commit as the note, not merely a UI warning.
export async function guardSharedEncounterWrite(me,n,previous){
 if(!n?.patient||!n?.clinic||previous&&lockedNote(previous)||!idOk(n.id)||!["staff","admin"].includes(me.kind))return null;
 const group=(await store.get("branchLinks",n.clinic))?.group;
 if(!group||!await linkFor(group,n.clinic,n.patient))return null;
 const ctx=await current(me,n.clinic),s=await config(ctx);if(!s.enabled)return null;
 return leaseWrite(me,n.clinic,n.patient,n.id,me.sharedTab);
}
export async function sharedBranchApi(me,action,b={},now=Date.now()){
 const ctx=await current(me,b.clinic),s=await config(ctx),enabled=s.enabled;
 if(action==="status")return {grouped:!!ctx.group,enabled,search:enabled&&ctx.search,clinical:enabled&&ctx.clinical,manage:ctx.admin&&!!ctx.group};
 if(action==="settings"){
   if(!ctx.admin||!ctx.group)fail(403,"Organization administrator access required.");
   const members=[];for(const r of s.members||[]){const c=await readRecord("clinics",r._id);if(active(c?.item))members.push({id:r._id,name:c.item.name||"Clinic"})}
   if(b.save!==true)return {group:ctx.groupName,members,enabled:s.raw?.enabled===true,participants:list(s.raw?.participants)};
   if(b.confirmed!==true||typeof b.enabled!=="boolean"||!Array.isArray(b.participants)||b.participants.some(x=>!members.some(c=>c.id===x))||new Set(b.participants).size!==b.participants.length||b.enabled&&b.participants.length<2)fail(400,"Choose at least two participating branches and confirm approved data sharing.");
   const configData={enabled:b.enabled,participants:b.participants,updatedAt:iso(),updatedBy:me.uid};
   try{await store.commit([versioned(SETTINGS,ctx.group,s.version,{data:JSON.stringify(configData)}),auditRow(me,ctx.clinic,"Group patient sharing "+(b.enabled?"enabled":"disabled")+" · "+b.participants.length+" participating branches")])}catch{fail(409,"Group settings changed. Refresh and retry.")}
   return configData;
 }
 if(!enabled&&action!=="unlink"&&!(action==="chart"&&ctx.admin&&ctx.group))return action==="presence"||action==="chart"?{enabled:false}:fail(403,"Shared charts are disabled for this clinic.");
 if(action==="search"){
   if(!ctx.search)fail(403,"Branch-wide patient search permission required.");
   const q=String(b.query||"").trim().slice(0,120),key=norm(q),digits=q.replace(/\D/g,"");
   if(key.length<3)fail(400,"Enter at least three characters or a date of birth.");
   const results=[];
   for(const c of s.participants){
     const rows=await store.query("records",[["coll","patients"],["clinic",c.id]]);
     for(const r of rows){const p=data(r);if(p.status==="Inactive"||restricted(p))continue;
       if(!(norm(p.name).includes(key)||p.dob===q||norm(p.id)===key||digits.length>=4&&String(p.phone||"").replace(/\D/g,"").includes(digits)))continue;
       if(await store.get("mergedCharts",p.id))continue;
       const l=await linkFor(ctx.group,c.id,p.id),local=l&&await store.get(SITES,siteKey(ctx.group,l.identity,ctx.clinic));
       results.push({...demo(p,c.id),clinicName:c.name,localPatient:c.id===ctx.clinic?p.id:local?.patient||"",identity:l?.identity||""});
     }
   }
   results.sort((a,b)=>(b.clinic===ctx.clinic)-(a.clinic===ctx.clinic)||a.name.localeCompare(b.name));
   const seen=new Set(),show=results.filter(r=>{const k=r.identity||r.id;if(seen.has(k))return false;seen.add(k);return true}).slice(0,20);
   for(const c of new Set(show.map(x=>x.clinic)))await audit(me,"shared-branch-patient-search",c);
   return {results:show.map(({identity,...r})=>r)};
 }
 if(action==="link"){
   if(!ctx.search||!ctx.register)fail(403,"Branch search and local patient registration permission required.");
   if(!idOk(b.sourceClinic)||!s.participants.some(c=>c.id===b.sourceClinic)||b.sourceClinic===ctx.clinic)fail(403,"Select another participating branch.");
   const other=await pt(b.sourceClinic,b.source);
   if(restricted(other)||b.confirmed!==true||!dayOk(b.dob)||b.dob!==other.dob||String(b.phoneLast||"")!==phoneLast(other)||!phoneLast(other)&&!b.local)fail(400,"Verify the exact date of birth and last four digits of phone; if no phone is on file, link a verified existing local record.");
   const sourceLink=await linkFor(ctx.group,b.sourceClinic,other.id),oldRaw=await store.get(LINKS,other.id);
   if(oldRaw&&!sourceLink)fail(409,"Source is linked in another group. Administrator review required.");
   const identity=sourceLink?.identity||uuid(),localAlias=await store.get(SITES,siteKey(ctx.group,identity,ctx.clinic));
   if(localAlias){const p=await pt(ctx.clinic,localAlias.patient);if(!await linkFor(ctx.group,ctx.clinic,p.id))fail(409,"Local link needs review.");return {patient:demo(p,ctx.clinic),created:false}}
   let p,created=false;
   if(b.local){p=await pt(ctx.clinic,b.local);if(!exact(p,other)||restricted(p)||phoneLast(p)&&phoneLast(other)&&phoneLast(p)!==phoneLast(other)||await store.get(LINKS,p.id))fail(409,"Local patient identity differs or already has a link. Review before linking.")}
   else{
     const candidates=(await store.query("records",[["coll","patients"],["clinic",ctx.clinic]])).map(data).filter(p=>exact(p,other));
     if(candidates.length)return {needsLocal:true,candidates:candidates.map(p=>({...demo(p,ctx.clinic),inactive:p.status==="Inactive"}))};
     p={id:uuid(),clinic:ctx.clinic,name:other.name,dob:other.dob,phone:str(other.phone,40),email:str(other.email,160),sex:str(other.sex,60),sexAtBirth:str(other.sexAtBirth,60),ins:"Not documented",allergies:"Not documented",smsConsent:"",status:"Active",docs:[],dx:[],medications:[],intakes:[],notes:[],vitalsLog:[],clinicalHistory:{},historyReview:[],portalAccess:{status:"No access",history:[]},registeredVia:"Verified branch patient linkage",registeredAt:iso(),registeredBy:me.uid};created=true;
   }
   const bind=(clinic,patient)=>[{coll:LINKS,id:patient,createOnly:true,fields:{group:ctx.group,clinic,patient,identity,at:iso(),actor:me.uid}},{coll:SITES,id:siteKey(ctx.group,identity,clinic),createOnly:true,fields:{group:ctx.group,clinic,patient,identity}}];
   try{await store.commit([versioned(SETTINGS,ctx.group,s.version,withoutId(s.version.row)),...(sourceLink?[]:bind(b.sourceClinic,other.id)),...bind(ctx.clinic,p.id),...(created?[row("patients",p,me)]:[]),auditRow(me,ctx.clinic,"Verified branch patient linked · "+p.id)])}catch{fail(409,"A linked patient or settings changed. Search again; no duplicate chart was created.")}
   await audit(me,"shared-branch-patient-linked",b.sourceClinic,other.id,identity);
   return {patient:created?p:demo(p,ctx.clinic),created};
 }
 const p=await pt(ctx.clinic,b.patient,{allowInactive:true}),l=await linkFor(ctx.group,ctx.clinic,p.id);
 if(action==="chart")return {enabled,linked:!!l,search:enabled&&ctx.search&&ctx.register,clinical:enabled&&ctx.clinical&&!restricted(p),canUnlink:ctx.admin&&!!l};
 if(!l)fail(404,"Patient is not linked to this clinic group.");
 if(action==="history"){
   if(!ctx.clinical||restricted(p))fail(403,"Permission to view branch-wide clinical records required or sharing is restricted.");
   return {locations:await clinicalHistory(ctx,s,l,me)};
 }
 if(action==="note"){
   if(!ctx.clinical||restricted(p))fail(403,"Permission to view branch-wide clinical records required or sharing is restricted.");
   const sites=await linkedSites(ctx,s,l),site=sites.find(x=>x.site.id===b.sourceClinic&&x.site.id!==ctx.clinic);
   if(!site||restricted(site.p)||!idOk(b.note))fail(404,"Linked note unavailable.");
   const n=await readRecord("notes",b.note);
   if(!n||n.clinic!==site.site.id||n.item.patient!==site.p.id||!noteSafe(n.item))fail(404,"Linked note unavailable.");
   await audit(me,"shared-branch-signed-note",site.site.id,site.p.id,b.note);
   return {clinicName:site.site.name,date:str(n.item.signedBody.date||n.item.date,20),provider:str(n.item.signedBody.provider||n.item.provider,160),body:str(n.item.signedBody.body,500000),addenda:limited(n.item.addenda,30).filter(x=>!restricted(x)).map(x=>({at:str(x.at,40),by:str(x.by,160),text:str(x.text||x.body,12000)}))};
 }
 if(action==="unlink"){
   if(!ctx.admin||b.confirmed!==true||str(b.reason,300).trim().length<3)fail(403,"Administrator and reason required to unlink charts.");
   const key=siteKey(ctx.group,l.identity,ctx.clinic),v=await store.getVersioned(LINKS,p.id),sv=await store.getVersioned(SITES,key);
   if(!v||!sv||v.row.identity!==l.identity||sv.row.patient!==p.id)fail(409,"Link changed. Refresh.");
   try{await store.commit([versioned(SETTINGS,ctx.group,s.version,withoutId(s.version.row)),{coll:LINKS,id:p.id,delete:true,ifVersion:v.version},{coll:SITES,id:key,delete:true,ifVersion:sv.version},auditRow(me,ctx.clinic,"Branch link removed · "+p.id+" · "+str(b.reason,300))])}catch{fail(409,"Link changed. Refresh.");}
   return {unlinked:true};
 }
 if(action==="presence"){
   if(!isTab(b.tab))fail(400,"Invalid chart session.");
   const key=hash(l.identity+"|"+ctx.clinic+"|"+leaseOwner(me,b.tab)),owner=leaseOwner(me,b.tab);
   // Presence is advisory and expires even when the browser crashes.
   if(b.close===true){
     const v=idOk(b.note)&&await store.getVersioned(LOCKS,b.note);
     if(v&&v.row.clinic===ctx.clinic&&v.row.patient===p.id&&v.row.owner===owner)try{await store.commit([{coll:LOCKS,id:b.note,delete:true,ifVersion:v.version}])}catch{}
     await store.commit([{coll:PRESENCE,id:key,delete:true}]);return {closed:true}
   }
   await store.commit([{coll:PRESENCE,id:key,fields:{group:ctx.group,identity:l.identity,clinic:ctx.clinic,patient:p.id,expires:String(now+ttl)}}]);
   let conflict=false;
   if(idOk(b.note)&&(ctx.admin||ctx.policy?.clinical)){
     const n=await readRecord("notes",b.note);
     if(!n||n.clinic===ctx.clinic&&n.item.patient===p.id&&!lockedNote(n.item)){
       try{const old=await store.get(LOCKS,b.note);if(!old||old.owner!==owner||Number(old.expires)<=now+35000){const w=await leaseWrite(me,ctx.clinic,p.id,b.note,b.tab,now);await store.commit([w])}}catch{conflict=true}
     }
   }
   const entries=await store.query(PRESENCE,[["identity",l.identity],["group",ctx.group]]);
   // Remove expired presence on the next chart access; compare versions to avoid deleting a refreshed session.
   for(const old of entries.filter(x=>Number(x.expires)<=now).slice(0,20)){const v=await store.getVersioned(PRESENCE,old._id);if(v&&Number(v.row.expires)<=now)try{await store.commit([{coll:PRESENCE,id:old._id,delete:true,ifVersion:v.version}])}catch{}}
   const peers=[];
   if((ctx.search||ctx.clinical)&&!restricted(p))for(const x of entries.filter(x=>x.clinic!==ctx.clinic&&Number(x.expires)>now&&s.participants.some(c=>c.id===x.clinic))){
     try{const peer=await pt(x.clinic,x.patient,{allowInactive:true});if(!restricted(peer)&&await linkFor(ctx.group,x.clinic,x.patient))peers.push(x)}catch{}
   }
   return {enabled:true,conflict,locations:[...new Set(peers.map(x=>s.participants.find(c=>c.id===x.clinic).name))]};
 }
 fail(404,"Not found.");
}
