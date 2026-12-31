"use strict";
// Medical aesthetics and IV therapy as built-in note templates: listed in Settings > Templates with an on/off switch
// per clinic, and offered in "Visit template". The notes themselves live in edge-aesthetics.js and edge-iv.js.
window.EdgeProcedureTemplates=(()=>{
const LIST=[
 {key:"aesthetics",name:"Medical aesthetics",spec:"Aesthetics",kind:"procedure note",use:"Neurotoxin and dermal filler consultations, treatments and follow-ups. Uses its own sections instead of the SOAP sections.",sections:[
  ["Consultation and review",["Visit type (consultation, treatment, follow-up)","Patient concerns and goals","Relevant history and previous treatments","Medication, allergy and contraindication review","Aesthetic examination","Clinical assessment"]],
  ["Consent and preparation",["Treatment consent status and details","Clinical photo consent","Preparation / anesthesia","Technique / procedure details"]],
  ["Products administered",["Neurotoxin and dermal filler, each with product, lot, expiration, reconstitution, amount given and waste"]],
  ["Facial injection map",["Front, patient left and patient right views","Numbered sites with location and amount, checked against the total given"]],
  ["Before / after photographs",["Optional, with photo consent"]],
  ["Outcome and follow-up",["Immediate response / tolerance","Adverse events / management","Aftercare instructions","Follow-up plan"]],
  ["Diagnosis and coding (optional)",["Diagnosis codes","Service code"]]]},
 {key:"iv",name:"IV therapy / hydration",spec:"IV therapy",kind:"administration record",use:"Records an infusion given under an existing order. It is signed as its own record under Nursing procedure notes, and a nurse's entry goes to the provider to co-sign.",sections:[
  ["Order and assessment",["Visit type (IV hydration or IV therapy)","Ordering / reviewing provider","Existing signed order reference","Indication","Allergy / safety review","Consent status and details","Pre-infusion assessment / vitals"]],
  ["Fluids and access",["Fluid / solution","Ordered volume and rate","Access type, site, gauge, attempts and patency"]],
  ["Additives and medications",["Each additive with ordered dose, actual dose, route, lot and expiration"]],
  ["Infusion administration and monitoring",["Outcome, actual volume and rate","Start and stop date and time","Monitoring entries with time, vitals and observations","Post-infusion assessment / vitals"]],
  ["Response and disposition",["Patient response","Adverse event / reason stopped","Interventions / provider notification","Disposition / IV removal and site","Education / discharge instructions","Follow-up plan"]]]}
];
const get=k=>LIST.find(t=>t.key===k),on=k=>!builtinOff().includes("procedure:"+k);
const size=t=>t.sections.length+" sections \u00b7 "+t.sections.reduce((a,s)=>a+s[1].length,0)+" items";
const rows=()=>LIST.map(t=>builtinTplRow("procedure:"+t.key,t.name,t.spec+" \u00b7 "+t.kind,size(t))).join("");
function preview(k){const t=get(k);if(!t||!canViewTemplates())return;psyCss();
 modal(t.name,callout("Built-in "+t.kind+". "+t.use+" Its sections are fixed, so it can't be copied and edited.")+t.sections.map(([h,items])=>'<section class="psy-sec"><h3 style="padding:10px 14px">'+esc(h)+'</h3><div class="psy-body">'+items.map(i=>'<div>'+esc(i)+'</div>').join("")+'</div></section>').join(""),"","",true)}
function cards(n){const l=LIST.filter(t=>on(t.key));if(!l.length)return "";
 return '<h3 style="margin:16px 0 8px">Procedure notes</h3><div class="tpl-list">'+l.map(t=>{const ok=t.key!=="iv"||window.EdgeIV?.allowed();return '<button type="button" class="tpl-card" data-action="procedurenote:'+t.key+'"'+(ok?"":" disabled")+'><strong>'+esc(t.name)+'</strong><small>'+esc(t.spec)+' \u00b7 built in</small><span>'+esc(t.key==="iv"?(ok?"Opens a separate signed record; this note stays as it is":"Needs a nurse, clinician or supervisor at this clinic. Administrators: open your clinician record\u2019s Credentials and choose This clinician is me"):"Replaces this note\u2019s sections")+'</span></button>'}).join("")+'</div>'}
// From "Visit template" in an open draft.
function use(k){const n=noteDraft;if(!n||locked(n)||!canEdit()||!get(k)||n.clinic!==clinicId)return;if(!on(k))return toast("That built-in template is turned off for this clinic.");
 if(k==="iv"){captured();return EdgeIV.start(n.patient)}
 if(!confirm("Change this draft to a Medical aesthetics note?\n\nIt has its own sections, so anything typed in this draft is cleared. The appointment, date, vitals and diagnoses stay. You can\u2019t switch back in this note."))return;
 captured();EdgeAesthetics.convert(n);close();render();autosaveNote(true);toast("Loaded Medical aesthetics.")}
return {LIST,on,rows,preview,cards,use};
})();
