"use strict";
window.EdgeIV=(()=>{
const R=window.EdgeIVRecord;
let editing=null;
const btnIV=(l,a,cls="")=>'<button type="button" class="btn small '+cls+'" data-iv-action="'+esc(a)+'">'+esc(l)+'</button>';
const grid=x=>'<div class="aes-grid">'+x+'</div>';
const fld=(l,k,v="",type="text",max=250)=>'<label class="field"><span>'+esc(l)+'</span><input data-iv-field="'+k+'" type="'+type+'" value="'+esc(v)+'" maxlength="'+max+'"></label>';
const tx=(l,k,v)=>'<label class="field"><span>'+esc(l)+'</span><textarea data-iv-field="'+k+'" rows="3" maxlength="1500">'+esc(v)+'</textarea></label>';
const sel=(l,k,opts,v)=>'<label class="field"><span>'+esc(l)+'</span><select data-iv-field="'+k+'"><option value="">Select…</option>'+opts.map(o=>{const a=Array.isArray(o)?o:[o,o];return '<option value="'+esc(a[0])+'" '+(v===a[0]?"selected":"")+'>'+esc(a[1])+'</option>'}).join("")+'</select></label>';
const section=(title,html)=>'<section class="composer-sect"><div class="composer-title"><h2>'+esc(title)+'</h2></div>'+html+'</section>';
function actor(){
 if(external||sessionBlocked())return null;
 const me=window.EDGE_REAL?.me;
 // An administrator login works as the clinician marked "This clinician is me"; a subadministrator who is a provider works as one.
 if(me?.kind==="admin"){const s=previewAccount()?null:linkedSigner();return s&&s.clinic===clinicId?{id:s.id,name:s.name,role:"Clinician"}:null}
 if(me?.kind==="staff"&&me.clinic===clinicId&&meProvider())return {id:me.recordId,name:topName(),role:"Clinician"};
 if(me){if(me.kind!=="staff"||!["Nurse","Clinician","Supervisor"].includes(me.role)||me.clinic!==clinicId)return null;return {id:me.recordId,name:topName(),role:me.role}}
 if(!["Nurse","Clinician","Supervisor"].includes(role))return null;
 return {id:staffPreviewId,name:topName(),role};
}
const offered=()=>window.EdgeProcedureTemplates?.on("iv")!==false;
const chartButton=p=>actor()&&offered()?'<button type="button" class="btn small" data-iv-action="new" data-patient="'+esc(p.id)+'">IV therapy note</button>':"";
const ordering=()=>[...clinicProviders(),...db.staff.filter(u=>u.clinic===clinicId&&u.role==="Subadministrator"&&u.isProvider===true&&(u.access?.status||"Active")!=="Suspended")];
const providers=()=>ordering().map(p=>[p.id,p.name]);
function start(pid){
 const a=actor();if(!a||!offered()||!P(pid))return;
 editing={pid,clinic:clinicId,actor:a,provider:"",attested:false,r:R.blank()};
 if(a.role!=="Nurse")editing.provider=a.id;
 form();
}
function capture(){
 const root=document.querySelector("[data-iv-root]");if(!root||!editing)return;
 for(const el of root.querySelectorAll("[data-iv-field]")){
  const k=el.dataset.ivField,v=el.value,add=el.closest("[data-iv-additive]"),mon=el.closest("[data-iv-monitoring]");
  if(add&&editing.r.additives[Number(add.dataset.ivAdditive)])editing.r.additives[Number(add.dataset.ivAdditive)][k]=v;
  else if(mon&&editing.r.monitoring[Number(mon.dataset.ivMonitoring)])editing.r.monitoring[Number(mon.dataset.ivMonitoring)][k]=v;
  else if(k==="provider")editing.provider=v;else if(Object.hasOwn(editing.r,k))editing.r[k]=v;
 }
 editing.attested=!!root.querySelector("[data-iv-attest]")?.checked;
}
function additive(a,i){
 return '<div class="iv-additive" data-iv-additive="'+i+'"><div class="aes-row"><strong>Additive '+(i+1)+'</strong>'+btnIV("Remove","remove-additive:"+i)+'</div>'+grid(fld("Product / additive (e.g. NAD+)","name",a.name)+fld("Ordered dose and units","orderedDose",a.orderedDose)+fld("Actual dose and units / not given","administeredDose",a.administeredDose)+fld("Route as ordered","route",a.route)+fld("Lot number","lot",a.lot)+fld("Expiration","expiry",a.expiry,"date")+fld("Preparation / other details","notes",a.notes))+'</div>';
}
function monitoring(m,i){return '<div class="iv-additive" data-iv-monitoring="'+i+'"><div class="aes-row"><strong>Observation '+(i+1)+'</strong>'+btnIV("Remove","remove-monitoring:"+i)+'</div>'+grid(fld("Date","date",m.date,"date")+fld("Time","time",m.time,"time")+fld("Measured vitals (BP, HR, SpO₂, etc.)","vitals",m.vitals)+tx("Assessment / response","observations",m.observations))+'</div>'}
function form(){
 if(!editing||!actor())return;
 const e=editing,r=e.r;
 modal("IV therapy / hydration administration · "+P(e.pid).name,'<div data-iv-root>'+callout("Record actual care against an existing authorized order. This note does not generate an order, recommend a dose, or authorize an additive. Record measurements and findings actually obtained.")+
 section("Order and assessment",grid(sel("Visit type","type",R.TYPES,r.type)+sel("Ordering / reviewing provider","provider",providers(),e.provider)+tx("Existing signed order reference / instructions","orderRef",r.orderRef)+tx("Indication / reason for treatment","indication",r.indication)+tx("Allergy / safety review","allergyReview",r.allergyReview)+sel("Consent status","consent",R.CONSENTS,r.consent)+tx("Consent details / signed form reference","consentDetails",r.consentDetails)+tx("Pre-infusion assessment / vitals","preAssessment",r.preAssessment)))+
 section("Fluids and access",grid(fld("Fluid / solution","fluid",r.fluid)+fld("Ordered volume + units","orderedVolume",r.orderedVolume)+fld("Ordered rate + units","orderedRate",r.orderedRate)+fld("Access type","access",r.access)+fld("IV site / side","site",r.site)+fld("Catheter gauge","gauge",r.gauge)+fld("Insertion attempts","attempts",r.attempts)+fld("Patency / access assessment","patency",r.patency)))+
 section("Additives and medications",'<p class="muted">Enter each ordered additive and its actual dose separately. No dose or formulation is prefilled.</p>'+r.additives.map(additive).join("")+btnIV("Add additive / medication","add-additive","primary"))+
 section("Infusion administration and monitoring",grid(sel("Infusion outcome","outcome",R.OUTCOMES,r.outcome)+fld("Actual volume + units","actualVolume",r.actualVolume)+fld("Actual rate + units","actualRate",r.actualRate)+fld("Start date","startDate",r.startDate,"date")+fld("Start time","start",r.start,"time")+fld("Stop date","endDate",r.endDate,"date")+fld("Stop time","end",r.end,"time"))+r.monitoring.map(monitoring).join("")+btnIV("Add monitoring entry","add-monitoring","primary")+tx("Post-infusion assessment / vitals","postAssessment",r.postAssessment))+
 section("Response and disposition",grid(tx("Patient response","response",r.response)+tx("Adverse event / reason stopped","events",r.events)+tx("Interventions / provider notification","interventions",r.interventions)+tx("Disposition / IV removal and site","disposition",r.disposition)+tx("Education / discharge instructions","education",r.education)+tx("Follow-up plan","followup",r.followup)))+
 '<label class="check"><input type="checkbox" data-iv-attest '+(e.attested?"checked":"")+'> I am authorized and competent to document this care, verified the existing order, and recorded only actual care. '+(e.actor.role==="Nurse"?"I am authorized by my license and clinic policy for the documented IV tasks.":"")+'</label><p class="muted">Signing locks the procedure record. Nursing entries route to the selected provider for review.</p><div class="aes-row">'+btnIV("Sign administration record","sign","primary")+'</div><p role="status" data-iv-status class="aes-warning"></p></div>',"","",true);
}
function say(t){const s=document.querySelector("[data-iv-status]");if(s)s.textContent=t;toast(t)}
function sign(){
 const e=editing,a=actor();if(!e||!a||a.id!==e.actor.id||clinicId!==e.clinic||!P(e.pid))return;
 const err=R.validate(e.r);if(err)return say(err);
 const p=ordering().find(x=>x.id===e.provider);if(!p)return say("Choose the ordering / reviewing provider.");
 if(!e.attested)return say("Confirm the documentation attestation.");
 if(a.role==="Nurse"&&!confirm("Sign and route this record to "+p.name+"? Signed administration content is read-only."))return;
 const at=new Date().toISOString(),date=e.r.startDate||clinicNow().date,needs=a.id!==p.id||a.role==="Nurse",n={id:"iv-"+uid().slice(0,18),clinic:clinicId,patient:e.pid,date,time:e.r.start||"",medication:e.r.type,dose:[e.r.actualVolume,e.r.additives.map(x=>x.name).join(", ")].filter(Boolean).join(" · ").slice(0,120),route:"IV",site:e.r.site,lot:"",expires:"",tolerance:"",educated:false,comments:"",nurseId:a.id,nurseName:a.name,at,ivTherapy:{...e.r,orderingProviderId:p.id,orderingProviderName:p.name,attested:true,authorRole:a.role},cosign:needs?{status:"Pending",providerId:p.id,providerName:p.name,requestedAt:at}:{status:"Not requested"}};
 if(!recordTransaction(()=>{(db.nurseNotes??=[]).push(n);audit("IV administration record signed: "+n.id)}))return;
 editing=null;close();render();toast("IV administration record saved"+(needs?" and routed for provider review.":"."));
}
function content(n){
 const r=n.ivTherapy;
 return '<article class="clinical-document"><h1>'+esc(r.type)+' administration record</h1><p><strong>'+esc(name(n.patient))+'</strong> · '+esc(fmtDate(n.date))+'</p><p>Ordering / reviewing provider: '+esc(r.orderingProviderName)+'</p>'+R.lines(r).map(([h,lines])=>'<section class="doc-section"><h2>'+esc(h)+'</h2><div class="iv-print">'+lines.map(esc).join("\n")+'</div></section>').join("")+'<section class="doc-section"><h2>Electronic attestations</h2><p>Documented by '+esc(n.nurseName)+' · '+esc(r.authorRole)+' · '+esc(stamp(n.at))+'</p><p>'+esc(n.cosign?.status==="Co-signed"?"Reviewed by "+n.cosign.byName+" · "+stamp(n.cosign.at):n.cosign?.status==="Pending"?"Awaiting provider review: "+n.cosign.providerName:"Provider-authored record")+'</p></section></article>';
}
function canReview(n){const a=actor();return !!a&&["Clinician","Supervisor"].includes(a.role)&&n.cosign?.status==="Pending"&&n.cosign.providerId===a.id}
function view(n){
 if(!n?.ivTherapy||n.clinic!==clinicId)return;
 modal("IV administration record",content(n)+'<div class="aes-row">'+(canReview(n)?btnIV("Review and co-sign","cosign:"+n.id,"primary"):"")+(clinicalRole()||actor()?btnIV("Print / Save PDF","print:"+n.id):"")+'</div>',"","",true);
}
function review(n){const a=actor();if(!n||!canReview(n)||!confirm("Co-sign this administration record as the reviewing provider?"))return;const at=new Date().toISOString();if(!recordTransaction(()=>{n.cosign={...n.cosign,status:"Co-signed",by:a.id,byName:a.name,at};audit("IV administration record co-signed: "+n.id)}))return;view(n);render();toast("IV administration note co-signed.")}
document.addEventListener("click",e=>{
 const b=e.target.closest?.("[data-iv-action]");if(!b)return;e.preventDefault();const [cmd,id]=b.dataset.ivAction.split(":");
 if(cmd==="new")return start(b.dataset.patient);
 if(cmd==="cosign"||cmd==="print"){const n=(db.nurseNotes||[]).find(x=>x.id===id&&x.clinic===clinicId&&x.ivTherapy);if(!n)return;if(cmd==="cosign")review(n);else if(clinicalRole()||actor())printContent(content(n),printHeaderFor(P(n.patient),n.ivTherapy.type+" · "+fmtDate(n.date)));return}
 if(!editing||!actor()||!b.closest("[data-iv-root]"))return;capture();const r=editing.r;
 if(cmd==="sign")return sign();
 if(cmd==="add-additive"){if(r.additives.length>=20)return say("Maximum 20 additives.");r.additives.push({name:"",orderedDose:"",administeredDose:"",route:"",lot:"",expiry:"",notes:""})}
 else if(cmd==="remove-additive")r.additives.splice(Number(id),1);
 else if(cmd==="add-monitoring"){if(r.monitoring.length>=40)return say("Maximum 40 monitoring entries.");r.monitoring.push({date:clinicNow().date,time:"",vitals:"",observations:""})}
 else if(cmd==="remove-monitoring")r.monitoring.splice(Number(id),1);else return;
 form();
});
return {chartButton,view,start,allowed:()=>!!actor()};
})();
