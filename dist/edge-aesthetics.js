"use strict";
window.EdgeAesthetics=(()=>{
const R=window.EdgeAestheticRecord;
const attr=esc=>String(esc??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
const str=attr, button=(label,cmd,extra="")=>'<button type="button" class="btn small '+extra+'" data-aes-action="'+str(cmd)+'">'+str(label)+'</button>';
const input=(label,key,v,type="text",extra="")=>'<label class="field"><span>'+str(label)+'</span><input type="'+type+'" data-aes-field="'+key+'" value="'+str(v)+'" '+extra+'></label>';
const area=(label,key,v)=>'<label class="field"><span>'+str(label)+'</span><textarea data-aes-field="'+key+'" maxlength="2500" rows="3">'+str(v)+'</textarea></label>';
const select=(label,key,values,v)=>'<label class="field"><span>'+str(label)+'</span><select data-aes-field="'+key+'"><option value="">Select…</option>'+values.map(x=>'<option '+(v===x?'selected ':'')+'value="'+str(x)+'">'+str(x)+'</option>').join("")+'</select></label>';
const sect=(letter,title,body)=>'<section class="composer-sect aes-section"><div class="composer-title"><span class="soap-letter">'+letter+'</span><h2>'+str(title)+'</h2></div>'+body+'</section>';
const grid=html=>'<div class="aes-grid">'+html+'</div>';
const eligible=()=>typeof canEdit==="function"&&canEdit()&&!external&&!sessionBlocked();
const current=()=>eligible()&&noteDraft?.aesthetics&&noteDraft.clinic===clinicId&&!locked(noteDraft)&&!locked(scoped("notes").find(n=>n.id===noteDraft.id))?noteDraft:null;
const offered=()=>window.EdgeProcedureTemplates?.on("aesthetics")!==false;
const chartButton=p=>eligible()&&offered()?'<button type="button" class="btn small" data-aes-action="new" data-patient="'+str(p.id)+'">Aesthetics note</button>':"";
function create(pid){
  if(!eligible()||!offered()||!P(pid))return;
  const acct=role==="Clinician"&&previewAccount();
  openClinicalEncounter({id:uid(),clinic:clinicId,patient:pid,appointment:"",date:today(),provider:acct?acct.name:(window.EDGE_REAL?.me?.kind==="admin"?adminClinician()?.name:topName())||"",providerStaffId:acct?acct.id:"",specialty:R.TYPE,type:R.TYPE,brief:true,aesthetics:R.empty(),status:"Draft",s:"",o:"",a:"",p:"",vitals:"",tags:"",dx:[],cpt:"",codesConfirmed:false,newStatus:"Established",medImported:false,medSnapshot:[],medReview:"Not reviewed",historySnapshot:null});
}
// An open draft becomes an aesthetics note: the visit, vitals and diagnoses stay, the other template's sections go.
function convert(n){
  const keep=/^(id|clinic|patient|date|provider|providerStaffId|status|dx|dxAdded|vitalSnapshot|newStatus|feedback)$|^(appointment|visit|supervis|cosign|return)/i;
  for(const k of Object.keys(n))if(!keep.test(k))delete n[k];
  Object.assign(n,{specialty:R.TYPE,type:R.TYPE,brief:true,aesthetics:R.empty(),s:"",o:"",a:"",p:"",vitals:"",tags:"",dx:n.dx||[],cpt:"",codesConfirmed:false,medImported:false,medSnapshot:[],medReview:"Not reviewed",historySnapshot:null});
}
const cache=new Map();
const mapState=n=>{let s=cache.get(n.id);if(!s){s={view:"Front",product:"",move:""};cache.set(n.id,s);if(cache.size>50)cache.delete(cache.keys().next().value)}return s};
const canStock=()=>typeof stockView==="function"&&stockView();
function lotOptions(p){
  if(!canStock())return "";
  const lots=scoped("stockLots").filter(l=>stockAvailable(l)&&stockItem(l.item));
  return '<label class="field"><span>Inventory lot (optional reference)</span><select data-aes-lot><option value="">Choose a clinic lot…</option>'+lots.map(l=>'<option value="'+str(l.id)+'" '+(p.inventoryRef===l.id?"selected":"")+'>'+str(stockItem(l.item).name+" · "+l.number+" · "+l.expiry)+'</option>').join("")+'</select></label>';
}
function productCard(p,index,r){
  const mapped=R.totals(r,p.id), has=r.points.some(q=>q.product===p.id), amount=R.quantity(p.administered);
  return '<div class="aes-product" data-aes-product="'+str(p.id)+'"><div class="aes-row"><strong>Product '+(index+1)+' · '+str(p.kind)+'</strong>'+button("Remove","product-remove")+'</div>'+grid(
    input("Product / brand","name",p.name,"text",'maxlength="160"')+
    lotOptions(p)+input("Lot / batch number","lot",p.lot,"text",'maxlength="160"')+
    input("Expiration","expiry",p.expiry,"date")+
    input("Administered ("+R.unit(p)+")","administered",p.administered,"number",'min="0" step="0.001"')+
    input("Waste ("+R.unit(p)+")","waste",p.waste,"number",'min="0" step="0.001"')+
    input("Preparation / reconstitution details","reconstitution",p.reconstitution,"text",'maxlength="400"')
  )+'<small data-aes-total="'+str(p.id)+'" class="'+(has&&Math.abs(mapped-amount)>0.0001?"aes-warning":"muted")+'">'+(has?"Mapped: "+mapped+" "+R.unit(p)+" · "+(Math.abs(mapped-amount)<0.0001?"matches administered amount":"check against administered amount"):"No mapped sites")+'</small>'+(p.inventoryRef?'<small class="muted">Inventory reference: '+str(p.inventoryRef)+'</small>':"")+'</div>';
}
// Original, neutral diagram. It has no suggested injection locations or anatomical safety claims.
function face(view){
  const common='fill="#f2e4da" stroke="#6c777e" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';
  if(view==="Front")return '<path '+common+' d="M97 265 Q95 299 71 315 L209 315 Q186 299 183 265"/><path '+common+' d="M65 112 Q42 102 45 135 Q47 163 66 165 M215 112 Q238 102 235 135 Q233 163 214 165"/><path '+common+' d="M61 107 Q58 27 140 22 Q222 27 219 107 L213 185 Q196 264 140 277 Q84 264 67 185 Z"/><g fill="none" stroke="#6c777e" stroke-width="2" stroke-linecap="round"><path d="M79 104 Q99 89 120 102 M160 102 Q181 89 201 104 M79 120 Q99 111 121 121 Q101 133 79 120 M159 121 Q181 111 201 120 Q179 133 159 121 M136 122 Q133 151 124 170 Q140 181 156 170 M113 208 Q140 191 167 208 Q140 223 113 208 M127 239 Q140 245 153 239"/></g><g fill="#6c777e"><circle cx="100" cy="121" r="4"/><circle cx="180" cy="121" r="4"/></g>';
  let profile='<path '+common+' d="M104 253 L98 287 73 314 214 314 Q157 286 153 251"/><path '+common+' d="M94 258 Q56 238 52 181 L53 91 Q60 28 132 26 Q202 31 211 95 L208 125 230 154 208 165 205 184 214 195 203 205 Q202 244 161 259 Q128 281 94 258 Z"/><g fill="none" stroke="#6c777e" stroke-width="2" stroke-linecap="round"><path d="M167 107 Q189 97 204 108 M174 122 Q188 113 204 121 M198 185 L208 188 M190 204 Q200 207 205 205 M95 135 Q76 130 76 155 Q78 179 93 180 Q111 161 95 150 M95 182 Q107 192 110 199"/></g><circle cx="191" cy="122" r="3.5" fill="#6c777e"/>';
  return view==="Patient left"?'<g transform="translate(280 0) scale(-1 1)">'+profile+'</g>':profile;
}
function mapSvg(r,view,edit=false){
  const photo=r.photos[view],bg=photo?'<image href="'+str(photo.data)+'" x="0" y="0" width="280" height="340" preserveAspectRatio="xMidYMid meet"/>':face(view);
  return '<svg class="aes-map" viewBox="0 0 280 340" '+(edit?'data-aes-map role="img"':'role="img"')+' aria-label="'+str(view+' facial injection map')+'" xmlns="http://www.w3.org/2000/svg" style="background:#fff;border:1px solid #cbd5df;border-radius:8px;max-width:100%;height:auto">'+bg+r.points.map((q,i)=>q.view!==view||(!edit&&q.templatePending)?"":'<g '+(edit?'data-aes-marker="'+str(q.id)+'"':'')+' transform="translate('+q.x*2.8+' '+q.y*3.4+')"><circle r="9" stroke="#fff" stroke-width="1.8" fill="'+(q.templatePending?"#687b85":r.products.find(p=>p.id===q.product)?.kind==="Neurotoxin"?"#075b91":"#8f3866")+'"'+(q.templatePending?' stroke-dasharray="3 2"':"")+' /><text y="3" text-anchor="middle" font-size="9" font-weight="bold" fill="white">'+(i+1)+'</text></g>').join("")+'</svg>';
}
function photoControl(r,key){
 const photo=r.photos[key], disabled=r.photoConsent!=="Confirmed documented"?" disabled":"";
 return '<div class="aes-photo" data-aes-photo="'+str(key)+'"><strong>'+str(key)+'</strong>'+(photo?'<img alt="'+str(key)+' clinical photograph" src="'+str(photo.data)+'"><label class="field"><span>Caption</span><input data-aes-field="caption" maxlength="200" value="'+str(photo.caption)+'"></label>'+button("Remove photo","photo-remove"):'<small class="muted">No photo attached</small>')+'<label class="field"><span>'+str(photo?"Replace from file":"Upload photo")+'</span><input type="file" accept="image/jpeg,image/png" data-aes-upload="'+str(key)+'" '+disabled+'></label>'+(!R.VIEWS.includes(key)?'<button type="button" class="btn small soft" data-aes-action="photo-camera" aria-label="Use camera for '+str(key)+' photo"'+disabled+'>Use camera</button>':"")+'</div>';
}
function templatePanel(r,p){
 if(!p)return "";
 const offers=R.templates(p.kind);
 if(r.photos.Front)return '<p class="muted">Templates are available only on the standard front diagram, not on a patient photo.</p>';
 const pending=r.points.filter(q=>q.product===p.id&&q.templatePending).length;
 return '<div class="aes-template"><label class="field"><span>Documentation template</span><select data-aes-template><option value="">Select a region or pattern…</option>'+offers.map(t=>'<option value="'+str(t.id)+'">'+str(t.label)+'</option>').join("")+'</select></label><p class="muted">'+(p.kind==="Neurotoxin"?"Botox Cosmetic reference regions; check your specific product labeling. The illustrated placeholders are not injection instructions.":"Filler regions are placeholders, not standardized placements or counts.")+' Edit, move, remove or add actual marks. Confirm each actual site and enter its amount before signing.</p><div class="aes-row">'+button("Plot draft sites","template-plot","soft")+(pending?button("Remove unconfirmed ("+pending+")","template-clear"):"")+'</div></div>';
}
function mapPanel(n,r){
 const state=mapState(n);if(!r.products.some(p=>p.id===state.product))state.product=r.products[0]?.id||"";
 const p=r.products.find(p=>p.id===state.product);
 return '<div class="aes-mapping"><div><div class="aes-row"><div class="aes-views" role="group" aria-label="Facial view">'+R.VIEWS.map(v=>button(v,"view:"+v,state.view===v?"primary":"")).join("")+'</div></div>'+mapSvg(r,state.view,true)+'<p class="muted">Neurotoxin: blue · filler: rose · unconfirmed template: gray. Record actual locations; this diagram is not a treatment guide. '+(r.photos[state.view]?"Anatomical labels must be entered manually for patient photos.":"Click the diagram to suggest the anatomical site and side. Verify or edit the suggested label.")+'</p>'+photoControl(r,state.view)+'</div><div><label class="field"><span>Product for new marks</span><select data-aes-active-product><option value="">Select a product</option>'+r.products.map(q=>'<option value="'+str(q.id)+'" '+(state.product===q.id?"selected":"")+'>'+str(q.name||q.kind)+'</option>').join("")+'</select></label><p class="muted">'+(state.move?"Click the map to move the selected mark.":p?"Click the face to add a numbered site, or use Add site.":"Add a treatment product before marking injection sites.")+'</p>'+(p?button("Add site","point-add","soft"):"")+templatePanel(r,p)+'<div class="aes-sites">'+r.points.map((q,i)=>q.view!==state.view?"":'<div data-aes-point="'+str(q.id)+'" class="aes-site"><div class="aes-row"><strong>Site '+(i+1)+' · '+str(r.products.find(p=>p.id===q.product)?.name||r.products.find(p=>p.id===q.product)?.kind||"Product")+'</strong>'+button("Move","point-move",state.move===q.id?"primary":"")+button("Remove","point-remove")+'</div>'+(q.templatePending?'<p class="muted aes-template-pending">Draft placeholder · confirm only if this actual site was used.</p>'+button("Confirm actual site","template-confirm","soft"):"")+grid(input("Anatomical site / side","site",q.site,"text",'maxlength="120"')+input("Amount ("+R.unit(r.products.find(p=>p.id===q.product)||{})+")","amount",q.amount,"number",'min="0" step="0.001"')+input("Horizontal position (%)","x",q.x,"number",'min="0" max="100" step="0.1"')+input("Vertical position (%)","y",q.y,"number",'min="0" max="100" step="0.1"'))+'</div>').join("")+'</div></div></div>';
}
function history(n){
 const past=scoped("notes").filter(x=>x.patient===n.patient&&x.id!==n.id&&R.is(x)&&locked(x)&&!x.masked).sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,8);
 return past.length?'<div class="aes-history">'+past.map(x=>'<div><strong>'+str(fmtDate(x.date))+'</strong> · '+str(x.signedBody?.aesthetics?.visit||x.aesthetics?.visit||"Aesthetic visit")+'<small>'+str((x.signedBody?.aesthetics?.products||[]).map(p=>[p.name,p.administered,R.unit(p)].join(" ")).join("; "))+'</small>'+btn("Open record","opennote:"+x.id,"file","small")+'</div>').join("")+'</div>':'<p class="muted">No prior signed aesthetics encounters.</p>';
}
const Q=window.EdgeAestheticsIntake;
function linkedIntakes(n){syncEncounterScreenings(n);return (n.screeningSnapshot||[]).filter(r=>r.kind===Q.KIND)}
function intakePanel(n) {
 const p=P(n.patient),a=n.appointment?screeningAppointment(n.appointment):null,rows=linkedIntakes(n);
 const links=a&&pendingScreeners(a).includes(Q.KIND)?(canTextScreeners(a)?btn("Text questionnaire link","screensms:"+a.id,"chat","small",'type="button"'):"")+(canEmailScreeners(a)?btn("Email questionnaire link","screenemail:"+a.id,"mail","small",'type="button"'):""):"";
 return '<p class="muted">Patient-reported questionnaire answers from this visit automatically appear below and in the encounter record. Review the answers, exact product/device labeling, physical assessment and consent. No answer establishes eligibility or clearance.</p><div class="heading-actions">'+(!rows.length?button("Complete with patient","intake-complete","primary"):"")+(a?btn("Refresh results","screenrefresh","refresh","small",'type="button"'):"")+links+'</div>'+
 (rows.length?rows.map(r=>'<div class="settings-card" style="margin:12px 0">'+screenResultRow(p,r)+'<p><strong>Clinical review prompts</strong></p><div style="white-space:pre-wrap;overflow-wrap:anywhere">'+str(r.resultDetails)+'</div><details style="margin-top:8px"><summary>All patient-reported history</summary>'+r.answers.map(x=>'<div class="file-row">'+str(x)+'</div>').join("")+'</details></div>').join(""):'<p class="muted">'+(a&&pendingScreeners(a).includes(Q.KIND)?"Assigned questionnaire is outstanding.":"No questionnaire recorded for this encounter. Staff can complete it with the patient, or assign Aesthetics · New patient health history on an upcoming appointment or appointment type before the encounter begins.")+'</p>');
}
function intakeText(n){return linkedIntakes(n).map(r=>["Patient-reported aesthetics health history · "+r.source+" · "+(r.date||"Date not recorded"),...r.answers,"Clinical review prompts (not a clearance):",r.resultDetails,r.review?"Clinician review: "+r.review.by+" · "+r.review.at+(r.review.note?" — "+r.review.note:""):"Awaiting clinician review"].join("\n")).join("\n\n")}
function composer(n){
 const r=n.aesthetics||R.empty();
 return head("Medical aesthetics",name(n.patient)+" · "+fmtDate(n.date),btn("Save draft","savedraft","check",""))+(window.EdgeVisit?.banner(n)||"")+(n.feedback?callout("Supervisor feedback: "+n.feedback,"warn"):"")+'<div class="note-editor note-layout"><div class="panel note-main"><form id="noteForm" data-note-id="'+str(n.id)+'"><div class="composer-sect composer-meta">'+grid(field("Date of service","date","date",n.date,"required")+select("Visit type","visit",R.VISITS,r.visit))+'</div>'+
 sect("H","New patient aesthetics health history",intakePanel(n))+sect("S","Consultation and review",grid(area("Patient concerns / goals","concerns",r.concerns)+area("Relevant history and previous treatments","history",r.history)+area("Medication, allergy and contraindication review","review",r.review)+area("Aesthetic examination","exam",r.exam)+area("Clinical assessment","assessment",r.assessment)))+
 encounterVitals(n)+sect("C","Consent and preparation",grid(select("Treatment consent status","consent",R.CONSENTS,r.consent)+select("Clinical photo consent","photoConsent",["Confirmed documented","Not obtained / declined"],r.photoConsent)+area("Consent details / signed document reference","consentDetails",r.consentDetails)+area("Preparation / anesthesia","preparation",r.preparation)+area("Technique / procedure details","technique",r.technique))+'<p class="muted">Record whether consent was obtained; this entry does not replace a signed consent form. Use the existing chart documents workflow for signed forms.</p>')+
 sect("T","Products administered",'<div class="aes-row">'+button("Add neurotoxin","product-add:Neurotoxin","primary")+button("Add dermal filler","product-add:Dermal filler","primary")+'</div><p class="muted">Record actual use and waste. Lot references do not deduct stock or create prescriptions or charges.</p>'+(r.products.map((p,i)=>productCard(p,i,r)).join("")||'<p class="muted">No products documented.</p>'))+
 sect("M","Facial injection map",mapPanel(n,r))+
 sect("I","Before / after photographs",'<p class="muted">Optional, consented clinical photographs. Compressed copies stay in the encounter; keep originals in the approved chart document workflow when detail is needed.</p>'+grid(photoControl(r,"Before")+photoControl(r,"After")))+
 sect("P","Outcome and follow-up",grid(area("Immediate response / tolerance","response",r.response)+area("Adverse events / management","complications",r.complications)+area("Aftercare instructions","aftercare",r.aftercare)+area("Follow-up plan","followup",r.followup)))+
 sect("D","Diagnosis and coding (optional)",'<div class="form-grid">'+noteDxField(n)+'</div>'+dxPanel(n)+grid(field("Service code (CPT), if billed","cpt","text",n.cpt||"","id='finalCpt' maxlength='5' pattern='[0-9A-Z]{5}'")+'<label class="check"><input type="checkbox" name="codesConfirmed" '+(n.codesConfirmed?"checked":"")+'> I verified the service code.</label>'))+
 sect("H","Treatment history",history(n))+'<div role="status" class="aes-warning" data-aes-status></div></form>'+noteActionBar(n)+'</div>'+noteContextPanel(n)+'</div>';
}
function capture(f,n){
 if(!n?.aesthetics||!f?.querySelector("[data-aes-field]"))return;
 const r=n.aesthetics;
 for(const e of f.querySelectorAll("[data-aes-field]")){
  const k=e.dataset.aesField,v=e.value,prod=e.closest("[data-aes-product]"),point=e.closest("[data-aes-point]"),photo=e.closest("[data-aes-photo]");
  if(prod){const p=r.products.find(p=>p.id===prod.dataset.aesProduct);if(p&&Object.hasOwn(p,k)){if(k==="name"||k==="lot"||k==="expiry")if(p[k]!==v)p.inventoryRef="";p[k]=v}}
  else if(point){const q=r.points.find(q=>q.id===point.dataset.aesPoint);if(q&&Object.hasOwn(q,k)){if(k==="x"||k==="y"){const num=Number(v);if(v!==""&&Number.isFinite(num)){const pos=Math.max(0,Math.min(100,num));if(pos!==q[k]){q[k]=pos;if(q.siteSource==="diagram"||q.siteSource==="template"){q.siteSource="diagram";q.site=suggestSite(r,q.view,q.x,q.y);const site=point.querySelector('[data-aes-field="site"]');if(site)site.value=q.site}}}}else {if(k==="site"&&q.site!==v)q.siteSource="manual";q[k]=v}}}
  else if(photo){if(r.photos[photo.dataset.aesPhoto]&&k==="caption")r.photos[photo.dataset.aesPhoto].caption=v}
  else if(Object.hasOwn(r,k))r[k]=v;
 }
}
function content(n){const r=n.aesthetics||R.empty(),s=R.sections(r);
 s.SUBJECTIVE=[s.SUBJECTIVE,intakeText(n)].filter(Boolean).join("\n\n");
 s.OBJECTIVE=[noteVitalsText(n),historicalVitalsText(n),n.vitals&&"Recorded vitals: "+n.vitals,s.OBJECTIVE].filter(Boolean).join("\n");
 if(n.dx?.length)s.ASSESSMENT=[s.ASSESSMENT,n.dx.map(d=>d.join(" ")).join("; ")].filter(Boolean).join("\n");
 return Object.entries(s).map(([k,v])=>k+"\n"+(v||"[Not entered]")).join("\n\n");
}
function checks(n){let r=n.aesthetics,forms=linkedIntakes(n);return [{k:"aesIntake",label:"Aesthetics health history reviewed (when submitted)",ok:forms.every(Q.validReview),req:!!forms.length},{k:"aesVisit",label:"Visit type",ok:!!r.visit,req:true},{k:"aesConsent",label:"Treatment consent if applicable",ok:!r.products.length||!!r.consent,req:true},{k:"aesProducts",label:"Product and map reconciliation",ok:!R.validate(r,true),req:true},{k:"aesAssessment",label:"Clinical assessment",ok:!!r.assessment.trim(),req:false},{k:"aesAftercare",label:"Outcome and follow-up",ok:!!(r.aftercare||r.followup),req:false}]}
function warnings(n){let r=n.aesthetics,w=[];if(!r.assessment.trim())w.push("No clinical assessment documented");if(r.visit==="Treatment"&&!r.aftercare.trim())w.push("No aftercare instructions documented");if(r.visit==="Treatment"&&!r.response.trim()&&!r.complications.trim())w.push("Immediate response and adverse events not documented");if(n.cpt&&!n.codesConfirmed)w.push("Service code not marked verified");return w}
function validate(n){if(!n.aesthetics)return "Aesthetics record is missing.";if(linkedIntakes(n).some(r=>!Q.validReview(r)))return "Review the submitted patient aesthetics health history and document clinical assessment/clarifications before signing."; if(n.cpt&&!/^[0-9A-Z]{5}$/.test(n.cpt))return "Enter a valid five-character service code or leave it blank.";return R.validate(n.aesthetics,true)}
const title=t=>({SUBJECTIVE:"Consultation and review",OBJECTIVE:"Treatment details and photographs",ASSESSMENT:"Clinical assessment",PLAN:"Aftercare and follow-up"})[t]||t;
function print(r){
 if(!r)return "";
 const views=R.VIEWS.filter(v=>r.points.some(p=>p.view===v&&!p.templatePending)||r.photos[v]);
 return '<div class="aes-print">'+views.map(v=>'<figure style="display:inline-block;width:30%;min-width:130px;vertical-align:top;margin:6px 1%;break-inside:avoid"><figcaption style="font-weight:bold">'+str(v)+'</figcaption>'+mapSvg(r,v)+(r.photos[v]?.caption?'<small>'+str(r.photos[v].caption)+'</small>':"")+'</figure>').join("")+["Before","After"].filter(k=>r.photos[k]).map(k=>'<figure style="display:inline-block;width:45%;vertical-align:top;margin:6px 1%;break-inside:avoid"><figcaption style="font-weight:bold">'+k+'</figcaption><img style="max-width:100%;height:auto" alt="'+k+'" src="'+str(r.photos[k].data)+'"><small>'+str(r.photos[k].caption)+'</small></figure>').join("")+'</div>';
}
function refresh(n){const s=mapState(n);render();autosaveNote(true);return s}
const suggestSite=(r,view,x,y)=>r.photos[view]?"":R.siteAt(view,x,y);
function addPoint(n,x=50,y=50,clicked=false){const r=n.aesthetics,s=mapState(n);if(!r.products.some(p=>p.id===s.product))return toast("Select a product first.");if(r.points.length>=100)return toast("Maximum of 100 mapped sites per encounter.");const site=clicked?suggestSite(r,s.view,x,y):"";r.points.push({id:uid(),product:s.product,view:s.view,x,y,site,siteSource:clicked&&!r.photos[s.view]?"diagram":"manual",amount:""});refresh(n)}
function status(msg){let e=document.querySelector("[data-aes-status]");if(e)e.textContent=msg;toast(msg)}
// The upload and camera paths use the same bounded photo format and encounter storage.
function compressedPhoto(source,w,h){
 if(!w||!h)throw Error("The camera or image is not ready.");
 const canvas=document.createElement("canvas"),ratio=Math.min(1,640/Math.max(w,h));canvas.width=Math.max(1,Math.round(w*ratio));canvas.height=Math.max(1,Math.round(h*ratio));const ctx=canvas.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(source,0,0,canvas.width,canvas.height);
 let q=.85,data=canvas.toDataURL("image/jpeg",q);while(data.length>42000&&q>.18){q-=.1;data=canvas.toDataURL("image/jpeg",q)}
 if(data.length>42000)throw Error("Photo too large after compression. Use a smaller image or chart document.");return data;
}
let photoCamera=null;
const cameraValid=c=>photoCamera===c&&c.dialog.isConnected&&c.form.isConnected&&document.querySelector("#noteForm")===c.form&&current()?.id===c.noteId&&current()?.patient===c.patient&&clinicalSessionKey()===c.scope&&current()?.aesthetics.photoConsent==="Confirmed documented"&&!document.hidden;
function stopPhotoStream(c){c.request++;c.stream?.getTracks().forEach(t=>t.stop());c.stream=null;c.video.srcObject=null}
function closePhotoCamera(c=photoCamera){
 if(!c||photoCamera!==c)return;photoCamera=null;stopPhotoStream(c);c.observer?.disconnect();c.data="";c.image.removeAttribute("src");c.dialog.close();c.dialog.remove();if(c.opener.isConnected)c.opener.focus();
}
async function startPhotoCamera(c){
 stopPhotoStream(c);c.data="";c.image.hidden=true;c.image.removeAttribute("src");c.video.hidden=false;c.capture.disabled=true;c.retake.hidden=true;c.use.hidden=true;c.message.textContent="Allow camera access to open the preview.";
 const req=++c.request;
 try{
  if(!navigator.mediaDevices?.getUserMedia)throw Error("Camera access is unavailable.");
  const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"}},audio:false});
  if(!cameraValid(c)||c.request!==req){stream.getTracks().forEach(t=>t.stop());if(photoCamera===c&&!cameraValid(c))closePhotoCamera(c);return}
  c.stream=stream;c.video.srcObject=stream;await c.video.play();
  if(!cameraValid(c)||c.request!==req)return;
  c.capture.disabled=false;c.message.textContent="Position the patient in the preview and capture the image.";
 }catch{
  if(cameraValid(c)&&c.request===req){stopPhotoStream(c);c.video.hidden=true;c.retake.hidden=false;c.message.textContent="The camera could not be opened. Check camera permissions, retry, or use Upload photo."}
 }
}
function openPhotoCamera(n,key,opener){
 if(!["Before","After"].includes(key)||n.aesthetics.photoConsent!=="Confirmed documented")return status("Document clinical photo consent first.");
 closePhotoCamera();const dialog=document.createElement("dialog");dialog.className="aes-camera";dialog.setAttribute("aria-label",key+" clinical photo camera");
 dialog.innerHTML='<h2>'+key+' photo</h2><p role="status" data-camera-message class="muted"></p><video autoplay muted playsinline data-camera-video></video><img data-camera-image hidden alt="Captured '+key+' photo preview"><div class="aes-row"><button type="button" class="btn primary" data-camera-capture disabled>Capture photo</button><button type="button" class="btn" data-camera-retake hidden>Retake / retry</button><button type="button" class="btn primary" data-camera-use hidden>Use photo</button><button type="button" class="btn" data-camera-cancel>Cancel</button></div><p class="muted">Only the image you confirm is attached to this unsigned encounter.</p>';
 const q=sel=>dialog.querySelector(sel),c={dialog,form:opener.closest("#noteForm"),noteId:n.id,patient:n.patient,scope:clinicalSessionKey(),opener,key,video:q("[data-camera-video]"),image:q("[data-camera-image]"),message:q("[data-camera-message]"),capture:q("[data-camera-capture]"),retake:q("[data-camera-retake]"),use:q("[data-camera-use]"),request:0,stream:null,data:""};
 photoCamera=c;document.body.append(dialog);dialog.showModal();c.observer=new MutationObserver(()=>{if(!cameraValid(c))closePhotoCamera(c)});c.observer.observe(document.body,{childList:true,subtree:true});
 dialog.addEventListener("cancel",e=>{e.preventDefault();closePhotoCamera(c)});dialog.addEventListener("close",()=>closePhotoCamera(c));q("[data-camera-cancel]").onclick=()=>closePhotoCamera(c);
 c.capture.onclick=()=>{
  if(!cameraValid(c)){closePhotoCamera(c);return}
  try{c.data=compressedPhoto(c.video,c.video.videoWidth,c.video.videoHeight);stopPhotoStream(c);c.video.hidden=true;c.capture.disabled=true;c.image.src=c.data;c.image.hidden=false;c.retake.hidden=false;c.use.hidden=false;c.message.textContent="Review the image. Use photo to attach it, or retake."}
  catch(ex){c.message.textContent=ex.message||"The photo could not be captured."}
 };
 c.retake.onclick=()=>{if(cameraValid(c))startPhotoCamera(c);else closePhotoCamera(c)};
 c.use.onclick=()=>{
  if(!cameraValid(c)||!c.data){closePhotoCamera(c);return}
  captured();const live=current();if(!live||!cameraValid(c)){closePhotoCamera(c);return}
  live.aesthetics.photos[key]={data:c.data,caption:""};closePhotoCamera(c);refresh(live);
 };
 startPhotoCamera(c);
}
window.addEventListener("pagehide",()=>closePhotoCamera());
document.addEventListener("visibilitychange",()=>{if(document.hidden)closePhotoCamera()});

document.addEventListener("click",e=>{
 const b=e.target.closest?.("[data-aes-action]"),svg=e.target.closest?.("[data-aes-map]");
 if(!b&&!svg)return;if(b?.disabled)return;
 e.preventDefault();
 if(b?.dataset.aesAction==="new"){create(b.dataset.patient);return}
 const n=current();if(!n)return;captured();const r=n.aesthetics,s=mapState(n);
 if(svg){
  const mark=e.target.closest("[data-aes-marker]");if(mark&&!s.move){s.move=mark.dataset.aesMarker;refresh(n);return}
  const matrix=svg.getScreenCTM();if(!matrix)return;const pos=svg.createSVGPoint();pos.x=e.clientX;pos.y=e.clientY;const point=pos.matrixTransform(matrix.inverse());
  if(point.x<0||point.x>280||point.y<0||point.y>340)return;
  const coord=v=>Math.round(Math.max(0,Math.min(100,v))*10)/10,x=coord(point.x/280*100),y=coord(point.y/340*100);
  if(s.move){const q=r.points.find(q=>q.id===s.move&&q.view===s.view);if(q){q.x=x;q.y=y;if(q.siteSource==="diagram"||q.siteSource==="template"||!q.site){q.site=suggestSite(r,q.view,x,y);q.siteSource=r.photos[q.view]?"manual":"diagram"}}s.move="";refresh(n)}else addPoint(n,x,y,true);return
 }
 const [cmd,...parts]=b.dataset.aesAction.split(":"),arg=parts.join(":");
 const prod=b.closest("[data-aes-product]")?.dataset.aesProduct,point=b.closest("[data-aes-point]")?.dataset.aesPoint,photo=b.closest("[data-aes-photo]")?.dataset.aesPhoto;
 if(cmd==="intake-complete"){openScreenClinician(n.patient,Q.KIND);return}
 else if(cmd==="product-add"){if(r.products.length>=16)return status("Maximum 16 products per encounter.");if(!R.KINDS.includes(arg))return;r.products.push({id:uid(),kind:arg,name:"",lot:"",expiry:"",reconstitution:"",administered:"",waste:"",inventoryRef:""});s.product=r.products.at(-1).id}
 else if(cmd==="product-remove"){if(r.points.some(q=>q.product===prod)&&!confirm("Remove this product and all of its mapped sites?"))return;r.products=r.products.filter(p=>p.id!==prod);r.points=r.points.filter(q=>q.product!==prod);s.move=""}
 else if(cmd==="view"){if(!R.VIEWS.includes(arg))return;s.view=arg;s.move=""}
 else if(cmd==="template-plot"){
  const p=r.products.find(q=>q.id===s.product),key=document.querySelector("[data-aes-template]")?.value,pattern=R.templates(p?.kind).find(t=>t.id===key);
  if(!pattern)return status("Choose a documentation template first.");
  if(r.photos.Front)return status("Use the standard diagram for templates; label photos manually.");
  const used=new Set(r.points.filter(q=>q.product===p.id).map(q=>q.templateKey)),fresh=pattern.marks.filter(q=>!used.has(q.key));
  if(!fresh.length)return status("Those template markers have already been plotted for this product.");
  if(r.points.length+fresh.length>100)return status("Maximum of 100 mapped sites per encounter.");
  for(const q of fresh)r.points.push({id:uid(),product:p.id,view:q.view,x:q.x,y:q.y,site:q.site,siteSource:"template",templateKey:q.key,templatePending:true,amount:""});
  s.view="Front";s.move="";
 }
 else if(cmd==="template-clear"){r.points=r.points.filter(q=>q.product!==s.product||!q.templatePending);s.move=""}
 else if(cmd==="template-confirm"){const q=r.points.find(x=>x.id===point&&x.templatePending);if(!q)return;if(!q.site.trim()||!(R.quantity(q.amount)>0))return status("Enter the actual anatomical site and amount before confirming the marker.");q.templatePending=false}
 else if(cmd==="point-add"){addPoint(n);return}
 else if(cmd==="point-move"){s.move=s.move===point?"":point}
 else if(cmd==="point-remove"){r.points=r.points.filter(q=>q.id!==point);s.move=""}
 else if(cmd==="photo-camera"){openPhotoCamera(n,photo,b);return}
 else if(cmd==="photo-remove"){if(R.VIEWS.includes(photo)&&r.points.some(q=>q.view===photo)&&!confirm("Remove this photo and its mapped sites? Other views are unchanged."))return;delete r.photos[photo];if(R.VIEWS.includes(photo))r.points=r.points.filter(q=>q.view!==photo)}
 else return;
 refresh(n);
});
document.addEventListener("change",async e=>{
 const el=e.target,n=current();if(!n||!el.closest?.("#noteForm"))return;const r=n.aesthetics,s=mapState(n);
 if(el.matches("[data-aes-active-product]")){captured();s.product=el.value;refresh(n);return}
 if(el.matches("[data-aes-lot]")){captured();const p=r.products.find(q=>q.id===el.closest("[data-aes-product]")?.dataset.aesProduct),l=stockLot(el.value),item=l&&stockItem(l.item);if(p){if(l&&item&&stockAvailable(l)){p.name=item.name;p.lot=l.number;p.expiry=l.expiry;p.inventoryRef=l.id}else p.inventoryRef="";refresh(n)}return}
 if(el.matches("[data-aes-upload]")){
  const key=el.dataset.aesUpload,file=el.files[0],noteId=n.id;if(!file)return;captured();
  if(r.photoConsent!=="Confirmed documented")return status("Document clinical photo consent first.");
  if(!["image/jpeg","image/png"].includes(file.type)||file.size>15*1024*1024)return status("Choose a JPEG or PNG under 15 MB.");
  if(R.VIEWS.includes(key)&&r.points.some(q=>q.view===key)&&!confirm("Changing this background removes sites mapped on this view. Continue?"))return;
  try{
   const bitmap=await createImageBitmap(file);let data;try{data=compressedPhoto(bitmap,bitmap.width,bitmap.height)}finally{bitmap.close()}
   if(current()?.id!==noteId||current()?.aesthetics.photoConsent!=="Confirmed documented")return;
   captured();const live=current();live.aesthetics.photos[key]={data,caption:""};if(R.VIEWS.includes(key))live.aesthetics.points=live.aesthetics.points.filter(p=>p.view!==key);refresh(live);
  }catch(ex){status(ex.message||"Photo could not be opened.")}
  return;
 }
 if(el.matches("[data-aes-field]")){
  captured();if(el.dataset.aesField==="photoConsent")refresh(n);
  else {if(el.dataset.aesField==="x"||el.dataset.aesField==="y")refresh(n);else updateNoteProgress()}
 }
});
document.addEventListener("input",e=>{
 const el=e.target,n=current();if(!n||!el.matches?.("[data-aes-field]"))return;capture(el.closest("#noteForm"),n);
 const r=n.aesthetics;for(const node of document.querySelectorAll("[data-aes-total]")){const p=r.products.find(p=>p.id===node.dataset.aesTotal);if(!p)continue;const has=r.points.some(q=>q.product===p.id),m=R.totals(r,p.id),same=Math.abs(m-R.quantity(p.administered))<0.0001;node.textContent=has?"Mapped: "+m+" "+R.unit(p)+" · "+(same?"matches administered amount":"check against administered amount"):"No mapped sites";node.className=has&&!same?"aes-warning":"muted"}
});
function ledgerButton(n){return eligible()&&canPayments()&&locked(n)&&!n.masked&&R.is(n)?'<button type="button" class="btn" data-aes-charge="'+str(n.id)+'">Create patient charge</button>':""}
document.addEventListener("click",e=>{const b=e.target.closest?.("[data-aes-charge]");if(!b||!eligible()||!canPayments())return;const n=scoped("notes").find(n=>n.id===b.dataset.aesCharge&&locked(n)&&R.is(n)&&!n.masked);if(!n)return;e.preventDefault();chargeForm(n.patient,n.appointment||"");const f=document.querySelector('[name="encounter"]');if(f){f.value=n.id;const base=f.closest(".modal")||document;const date=base.querySelector('[name="date"]'),desc=base.querySelector('[name="description"]');if(date)date.value=n.signedBody?.date||n.date;if(desc)desc.value="Medical aesthetics treatment";}});
return {convert,chartButton,composer,capture,content,checks,warnings,validate,title,print,ledgerButton};
})();
