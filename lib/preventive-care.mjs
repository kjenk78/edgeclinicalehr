// Keep optional preventive-care data clinic-scoped and protect it from stale or
// unauthorized whole-record autosaves. Only explicit UI changes may alter it.
import HC from "../dist/preventive-care.cjs";
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
const same=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null);
const own=(x,k)=>Object.prototype.hasOwnProperty.call(x||{},k);
const keep=(item,prior,key)=>{if(own(prior,key))item[key]=prior[key];else delete item[key]};
const configRole=(me,clinic)=>me.kind==="admin"||me.kind==="staff"&&me.role==="Subadministrator"&&me.clinic===clinic;
const clinicalRole=(me,clinic)=>me.kind==="admin"||me.kind==="staff"&&me.clinic===clinic&&(["Clinician","Supervisor"].includes(me.role)||me.role==="Subadministrator"&&me.isProvider===true);
export function preservePreventiveSettings(item,prior,me){
 const explicit=item._preventiveCareSettingsEdit===true;delete item._preventiveCareSettingsEdit;
 if(!explicit){keep(item,prior,"preventiveCare");return false}
 if(!configRole(me,item.id))fail(403,"Preventive care settings require clinic administrator access.");
 if(!HC.validSettings(item.preventiveCare))fail(400,"Invalid preventive care settings.");
 item.preventiveCare=HC.settings(item.preventiveCare);return true;
}
export function preservePreventiveHistory(item,prior,me,clinic,now){
 const key=item._preventiveCareReview;delete item._preventiveCareReview;
 if(key==null){keep(item,prior,"preventiveCareHistory");return false}
 if(!clinicalRole(me,item.clinic))fail(403,"Preventive care reviews require clinical access.");
 const s=HC.settings(clinic?.preventiveCare),r=HC.BY[key];
 if(typeof key!=="string"||!r||clinic?.id!==item.clinic||!s.enabled||!s.categories[r.cat])fail(403,"This preventive care category is not enabled for the clinic.");
 const review=HC.normalizeEntry(key,item.preventiveCareHistory?.[key],now.slice(0,10));
 if(!review)fail(400,"Invalid preventive care review.");
 item.preventiveCareHistory={...(prior?.preventiveCareHistory||{}),[key]:{...review,reviewedAt:now,reviewedBy:me.name||me.email||me.uid}};return true;
}
const locked=n=>!!(n?.providerSignature||n?.signedBody||["Pending review","Signed","Returned"].includes(n?.status));
export function guardPreventiveNote(item,prior,me,clinic,now){
 // Signed clinical decisions remain historical facts even if the clinic later
 // disables the module. Never re-evaluate a signed snapshot.
 if(locked(prior)){
  if(!same(item.preventiveCareActions,prior.preventiveCareActions)||item.signedBody&&!same(item.signedBody.preventiveCareActions,prior.signedBody?.preventiveCareActions))fail(403,"Signed preventive care documentation cannot be changed.");
  return;
 }
 if(!own(item,"preventiveCareActions"))keep(item,prior,"preventiveCareActions");
 if(!own(item,"preventiveCareActions"))return;
 const actions=HC.actionMap(item.preventiveCareActions,now.slice(0,10));
 if(!actions)fail(400,"Invalid preventive care documentation.");
 const old=prior?.preventiveCareActions||{},cfg=HC.settings(clinic?.preventiveCare);
 if(!same(actions,old)){
  if(!clinicalRole(me,item.clinic)||clinic?.id!==item.clinic)fail(403,"Preventive care documentation requires clinical access.");
  for(const [key,v] of Object.entries(actions))if(!same(v,old[key])&&(!cfg.enabled||!cfg.categories[HC.BY[key].cat]))fail(403,"This preventive care category is not enabled for the clinic.");
 }
 item.preventiveCareActions=actions;
 if(locked(item)&&Object.keys(actions).length){
  const actual=HC.actionMap(item.signedBody?.preventiveCareActions,now.slice(0,10));
  if(!same(actual,actions)||!String(item.signedBody?.body||"").includes(HC.noteText(actions,now.slice(0,10)))||item.signedBody?.documentBody&&!String(item.signedBody.documentBody).includes(HC.noteText(actions,now.slice(0,10))))fail(400,"Confirm documented preventive care actions are included in the signed note.");
 }
}
