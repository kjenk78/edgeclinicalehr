(function(root,factory){const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.EdgeIVRecord=api})(typeof window==="object"?window:globalThis,function(){
"use strict";
const TEXT=["indication","orderRef","allergyReview","consentDetails","fluid","orderedVolume","orderedRate","access","site","gauge","attempts","patency","actualVolume","actualRate","preAssessment","postAssessment","response","events","interventions","disposition","education","followup"];
const TYPES=["IV hydration","IV therapy"], CONSENTS=["Confirmed documented","Declined","Not obtained / exception documented"], OUTCOMES=["Completed","Stopped early","Not started"];
const blank=()=>({version:1,type:"",consent:"",outcome:"",start:"",end:"",startDate:"",endDate:"",additives:[],monitoring:[],...Object.fromEntries(TEXT.map(k=>[k,""]))});
const validDate=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const validTime=v=>typeof v==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const validText=(v,n)=>typeof v==="string"&&v.length<=n;
const line=(l,v)=>v?.trim()?l+": "+v.trim():"";
function validate(r){
 if(!r||r.version!==1||!TYPES.includes(r.type)||!CONSENTS.includes(r.consent)||!OUTCOMES.includes(r.outcome)||!Array.isArray(r.additives)||r.additives.length>20||!Array.isArray(r.monitoring)||r.monitoring.length>40||!TEXT.every(k=>validText(r[k],1500)))return "Complete the IV record using valid entries.";
 if(!r.orderRef.trim()||!r.indication.trim())return "Document the existing authorized order reference and indication.";
 if(r.consent!=="Confirmed documented"&&!r.consentDetails.trim())return "Document the consent circumstances.";
 if(r.outcome==="Not started"){
  if(r.start||r.end||r.startDate||r.endDate||r.actualVolume.trim()||r.actualRate.trim())return "No infusion times or administered quantities may be recorded as not started.";
  if(!r.disposition.trim())return "Document why the infusion was not started.";
 }else{
  if(!r.fluid.trim()||!r.orderedVolume.trim()||!r.orderedRate.trim()||!r.actualVolume.trim()||!r.actualRate.trim()||!r.site.trim()||!r.access.trim()||!r.preAssessment.trim()||!r.postAssessment.trim())return "Record fluid, ordered and actual amount/rate, access, site, and pre/post assessments.";
  if(!validDate(r.startDate)||!validDate(r.endDate)||!validTime(r.start)||!validTime(r.end)||r.endDate+"T"+r.end<=r.startDate+"T"+r.start)return "Enter valid chronological infusion start and stop dates/times.";
  if(r.outcome==="Stopped early"&&!r.events.trim()&&!r.disposition.trim())return "Document why the infusion was stopped early.";
 }
 for(const a of r.additives){
  if(!a||!["name","orderedDose","administeredDose","route","lot","expiry","notes"].every(k=>validText(a[k],250))||!a.name.trim()||!a.orderedDose.trim()||!a.route.trim()||a.expiry&&!validDate(a.expiry))return "Each additive needs product name, ordered dose, route, and a valid expiration if entered.";
  if(r.outcome==="Not started"&&a.administeredDose.trim())return "Remove administered additive amounts from a not-started infusion.";
  if(r.outcome!=="Not started"&&!a.administeredDose.trim())return "Document the actual additive dose or explicitly note not given.";
 }
 for(const m of r.monitoring)if(!m||!validDate(m.date)||!validTime(m.time)||!validText(m.vitals,250)||!validText(m.observations,1500)||!m.vitals.trim()&&!m.observations.trim())return "Monitoring entries need a valid time and actual observations or measurements.";
 return "";
}
function lines(r){
 return [
 ["Visit and authorization",[line("Type",r.type),line("Indication",r.indication),line("Existing order reference",r.orderRef),line("Allergy / safety review",r.allergyReview),line("Consent",r.consent),line("Consent details",r.consentDetails)]],
 ["Infusion and access",[line("Fluid / solution",r.fluid),line("Ordered volume",r.orderedVolume),line("Ordered rate",r.orderedRate),line("Access",r.access),line("Site",r.site),line("Catheter gauge",r.gauge),line("Attempts",r.attempts),line("Patency / site assessment",r.patency)]],
 ["Additives",r.additives.map(a=>[a.name,line("Ordered dose",a.orderedDose),line("Actual dose",a.administeredDose),line("Route",a.route),line("Lot",a.lot),line("Expiry",a.expiry),line("Notes",a.notes)].filter(Boolean).join(" · "))],
 ["Administration and monitoring",[line("Outcome",r.outcome),r.startDate&&line("Start",r.startDate+" "+r.start),r.endDate&&line("Stop",r.endDate+" "+r.end),line("Actual volume",r.actualVolume),line("Actual rate",r.actualRate),line("Pre-infusion assessment",r.preAssessment),...r.monitoring.map(m=>[m.date+" "+m.time,m.vitals,m.observations].filter(Boolean).join(" · ")),line("Post-infusion assessment",r.postAssessment)]],
 ["Response and discharge",[line("Response",r.response),line("Adverse event / reason stopped",r.events),line("Interventions / provider notification",r.interventions),line("Disposition / access removal",r.disposition),line("Education",r.education),line("Follow-up",r.followup)]]
 ].map(([h,items])=>[h,items.filter(Boolean)]).filter(([,items])=>items.length);
}
return {TYPES,CONSENTS,OUTCOMES,TEXT,blank,validate,validDate,lines};
});
