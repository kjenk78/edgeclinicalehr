/* Versioned conservative preventive-care reminders. No diagnosis, prescription,
 * automated treatment, or full vaccine forecast. Missing clinical data stay unknown. */
(function(root,factory){const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.EdgePreventiveCore=api})(typeof window==="object"?window:globalThis,function(){
"use strict";
const VERSION="2027-01-01.v1", USP="https://www.uspreventiveservicestaskforce.org/uspstf/recommendation/", CDC="https://www.cdc.gov/vaccines/hcp/imz-schedules/", A="https://www.uspreventiveservicestaskforce.org/uspstf/recommendation-topics/uspstf-a-and-b-recommendations", V=CDC+"index.html";
const CATEGORIES={adult:"Adult preventive screenings",pediatric:"Pediatric preventive screenings",vaccine:"Immunization recommendations",lab:"Recommended laboratory screening",behavioral:"Behavioral health screenings",monitoring:"Medication and condition monitoring"};
const rule=(id,cat,name,min,max,source,guidance,extra={})=>Object.freeze({id,cat,name,min,max,source,guidance,...extra});
const RULES=Object.freeze([
 rule("crc","adult","Colorectal cancer screening",45,75,USP+"colorectal-cancer-screening","Average-risk screening; verify history, risk, symptoms and modality.",{methods:{"FIT":12,"Colonoscopy":120,"CT colonography":60,"Flexible sigmoidoscopy":60,"Stool DNA-FIT":null},order:"Colorectal cancer screening"}),
 rule("breast","adult","Breast cancer screening",40,74,USP+"breast-cancer-screening","Confirm guideline population and relevant anatomy, prior cancer/high-risk history and symptoms.",{methods:{"Mammography":24},order:"Screening mammography",anatomy:true}),
 rule("cervical","adult","Cervical cancer screening",21,65,USP+"cervical-cancer-screening","Confirm cervix, prior results, age-specific modality, exclusions and interval.",{anatomy:true,order:"Cervical cancer screening"}),
 rule("lung","adult","Lung cancer screening",50,80,USP+"lung-cancer-screening","Review smoking exposure (20 pack-years, current smoking or quit within 15 years), health and willingness for treatment.",{methods:{"Low-dose CT":12},order:"Low-dose CT lung screening",risk:true}),
 rule("bone","adult","Osteoporosis screening",65,Infinity,USP+"osteoporosis-screening","Confirm guideline population (women 65+; younger postmenopausal patients require risk assessment); individualized interval.",{anatomy:true,order:"DXA bone density"}),
 rule("bp","adult","Blood pressure screening",18,Infinity,USP+"hypertension-in-adults-screening","Review BP screening if no established hypertension; confirm abnormal office readings outside clinic."),
 rule("aaa","adult","Abdominal aortic aneurysm screening",65,75,USP+"abdominal-aortic-aneurysm-screening","Review sex at birth, smoking and family history; selective or contraindicated groups differ.",{risk:true,order:"Abdominal aortic aneurysm screening ultrasound"}),
 rule("vision","pediatric","Vision screening",3,5,USP+"vision-in-children-ages-6-months-to-5-years-screening","At least once in appropriate age range; verify prior screening.",{once:true}),
 rule("child_bmi","pediatric","High BMI assessment",6,17,USP+"high-body-mass-index-in-children-and-adolescents-interventions","Review age/sex-specific BMI percentile and indication; not adult BMI thresholds."),
 rule("a1c","lab","HbA1c / fasting glucose",35,70,USP+"screening-for-prediabetes-and-type-2-diabetes","Asymptomatic nonpregnant adults with overweight or obesity; earlier evaluation as indicated. A three-year interval may be reasonable after normal screening.",{methods:{"HbA1c (normal)":36,"Fasting glucose (normal)":36,"OGTT (normal)":36},order:"Hemoglobin A1c",lab:true,diabetes:true}),
 rule("lipids","lab","Lipid panel",18,Infinity,"https://tools.acc.org/LDL/","Assess cardiovascular risk; interval individualized by guideline, results and risk. Do not assume an annual test.",{order:"Lipid panel",lab:true}),
 rule("hcv","lab","Hepatitis C screening",18,79,USP+"hepatitis-c-screening","Screen eligible adults; repeat testing if ongoing risk.",{once:true,order:"Hepatitis C antibody with reflex to HCV RNA",lab:true}),
 rule("hiv","lab","HIV screening",15,65,USP+"hiv-screening","Screen eligible patients; assess ongoing risk, pregnancy and repeat testing.",{once:true,order:"HIV antigen/antibody",lab:true}),
 rule("hbv","lab","Hepatitis B screening",18,Infinity,"https://www.cdc.gov/hepatitis-b/hcp/diagnosis-testing/","Review prior adult screening using the triple panel; risk and pregnancy may require additional testing.",{once:true,order:"Hepatitis B triple panel",lab:true}),
 rule("sti","lab","STI screening",15,Infinity,A,"Review sexual history, pregnancy, exposure and site-specific indications. Do not infer risk from demographics.",{risk:true,lab:true}),
 rule("depression","behavioral","Depression screening",12,Infinity,USP+"depression-suicide-risk-screening-adults","Review age-specific recommendation, prior screening, diagnosed depression and systems for follow-up; interval individualized."),
 rule("anxiety","behavioral","Anxiety screening",8,64,A,"Review age-specific USPSTF recommendation, symptoms, prior diagnosis and follow-up; no fixed interval."),
 rule("flu","vaccine","Influenza vaccination",0,Infinity,CDC+"adult-notes.html","Annual season-based vaccination for eligible patients aged 6 months and older; confirm season, product, eligibility and precautions.",{vaccine:true}),
 rule("rzv","vaccine","Shingles vaccine (RZV)",50,Infinity,CDC+"adult-notes.html","Age 50+; younger immunocompromised adults may qualify. Verify prior doses and intervals before recommending a dose.",{vaccine:true}),
 rule("tdap","vaccine","Tdap / Td",19,Infinity,CDC+"adult-notes.html","Verify completed primary series and prior Tdap, pregnancy, wound indication, and last booster.",{vaccine:true,methods:{"Documented complete series and Tdap/Td booster":120}}),
 rule("pcv","vaccine","Pneumococcal vaccination",50,Infinity,CDC+"adult-notes.html","Age or risk eligibility; product, prior sequence and intervals determine the recommendation.",{vaccine:true}),
 rule("hbv_vax","vaccine","Hepatitis B vaccination",19,59,CDC+"adult-notes.html","Verify previous series; older adults may qualify by risk or preference.",{vaccine:true}),
 rule("hpv","vaccine","HPV vaccination",9,45,CDC+"index.html","Age, previous doses, immune status and shared decision-making determine series eligibility.",{vaccine:true}),
 rule("rsv","vaccine","RSV vaccination",50,Infinity,CDC+"adult-addendum.html","Age 75+ or increased risk when eligible at 50–74; pregnancy/infant guidance separate. Verify previous vaccination.",{vaccine:true}),
 rule("other_vax","vaccine","Additional / catch-up vaccine review",0,Infinity,V,"Review current age-based and catch-up schedules, risk, pregnancy, immunity, prior doses and contraindications; no automatic dose forecast.",{vaccine:true}),
 rule("child_vax","pediatric","Childhood preventive schedule review",0,17,V,"Review the current CDC child/adolescent vaccine schedule and age-specific preventive services. No automatic catch-up dosing."),
 rule("renal","monitoring","Renal function / urine albumin",18,Infinity,"https://diabetesjournals.org/care","Review established diabetes or kidney disease, treatment and individualized monitoring interval.",{order:"Urine albumin-to-creatinine ratio",lab:true,condition:"renal"}),
 rule("metabolic","monitoring","Antipsychotic metabolic monitoring",0,Infinity,"https://www.psychiatry.org/psychiatrists/practice/clinical-practice-guidelines","Review actual medication regimen, baseline/follow-up weight, glucose and lipids; confirm monitoring interval.",{order:"Lipid panel",lab:true,condition:"antipsychotic"}),
 rule("lithium","monitoring","Lithium monitoring",0,Infinity,"https://dailymed.nlm.nih.gov/dailymed/","Review prescribed lithium, renal/thyroid function, timing and level; confirm medication-specific protocol.",{order:"Lithium level",lab:true,condition:"lithium"}),
 rule("valproate","monitoring","Valproate safety monitoring",0,Infinity,"https://dailymed.nlm.nih.gov/dailymed/","Review current therapy and individualized labs, reproductive safety, liver and hematologic monitoring.",{order:"Valproate level",lab:true,condition:"valproate"})
]);
const BY=Object.fromEntries(RULES.map(r=>[r.id,r])), own=(o,k)=>Object.prototype.hasOwnProperty.call(o||{},k), str=(x,max)=>typeof x==="string"?x.trim().slice(0,max):"", date=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+"T00:00:00Z"))&&new Date(x+"T00:00:00Z").toISOString().slice(0,10)===x;
function age(dob,asof){if(!date(dob)||!date(asof)||dob>asof)return null;return +asof.slice(0,4)-+dob.slice(0,4)-(asof.slice(5)<dob.slice(5)?1:0)}
function addMonths(d,n){if(!date(d)||!Number.isInteger(n)||n<1)return "";const x=new Date(d+"T00:00:00Z"),day=x.getUTCDate();x.setUTCDate(1);x.setUTCMonth(x.getUTCMonth()+n);const last=new Date(Date.UTC(x.getUTCFullYear(),x.getUTCMonth()+1,0)).getUTCDate();x.setUTCDate(Math.min(day,last));return x.toISOString().slice(0,10)}
function settings(v){return {enabled:v?.enabled===true,categories:Object.fromEntries(Object.keys(CATEGORIES).map(k=>[k,v?.categories?.[k]===true])),encounterReminder:v?.encounterReminder===true}}
function validSettings(v){return !!v&&typeof v==="object"&&!Array.isArray(v)&&typeof v.enabled==="boolean"&&typeof v.encounterReminder==="boolean"&&v.categories&&typeof v.categories==="object"&&Object.keys(v.categories).every(k=>own(CATEGORIES,k)&&typeof v.categories[k]==="boolean")&&Object.keys(v).every(k=>["enabled","categories","encounterReminder"].includes(k))}
const ELIG=["Unknown","Eligible","Not indicated","Contraindication / precaution"], HIST=["Unknown","No prior completion verified","Completed / series verified"], ACTIONS=["Reviewed / counseled","Order requested","Deferred","Patient declined","Outside completion verified","Not indicated","Contraindication / precaution"];
function normalizeEntry(id,v,asof){const r=BY[id];if(!r||!v||typeof v!=="object"||Array.isArray(v)||!ELIG.includes(v.eligibility)||!HIST.includes(v.history)||!date(v.reviewedOn)||v.reviewedOn>asof)return null;
 const completed=date(v.completedOn)&&v.completedOn<=asof?v.completedOn:"", next=date(v.nextDue)&&(!completed||v.nextDue>=completed)?v.nextDue:"", method=str(v.method,100), details=str(v.details,500);
 if(v.history==="Completed / series verified"&&!completed)return null;if(v.history!=="Completed / series verified"&&completed)return null;
 if(v.eligibility==="Contraindication / precaution"&&!details)return null;
 return {eligibility:v.eligibility,history:v.history,completedOn:completed,nextDue:next,method,details,reviewedOn:v.reviewedOn,version:VERSION};
}
function normalizeAction(id,v,asof){const r=BY[id];if(!r||!v||!ACTIONS.includes(v.action)||!date(v.reviewedOn)||v.reviewedOn>asof)return null;const details=str(v.details,500),completedOn=date(v.completedOn)&&v.completedOn<=asof?v.completedOn:"";if(!details||v.action==="Outside completion verified"&&!completedOn)return null;return {id,name:r.name,action:v.action,details,completedOn:v.action==="Outside completion verified"?completedOn:"",reviewedOn:v.reviewedOn,...(typeof v.recordedAt==="string"&&Number.isFinite(Date.parse(v.recordedAt))&&v.recordedAt.slice(0,10)<=asof?{recordedAt:v.recordedAt}:{}),version:VERSION,source:r.source}}
function normalizeMap(v,fn,asof){if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).length>RULES.length)return null;let out={};for(let [k,x] of Object.entries(v)){const n=fn(k,x,asof);if(!n)return null;out[k]=n}return out}
const entryMap=(v,asof)=>normalizeMap(v,normalizeEntry,asof), actionMap=(v,asof)=>normalizeMap(v,normalizeAction,asof);
function normalA1cDate(orders,asof){return (orders||[]).filter(o=>o.status==="Reviewed"&&/^(?:hemoglobin a1c|hba1c|a1c)$/i.test(String(o.test).trim())).flatMap(o=>(o.results||[]).filter(r=>r.review&&date(r.reported)&&r.reported<=asof&&r.items?.some(i=>/^(?:hemoglobin a1c|hba1c|a1c)$/i.test(String(i.test).trim())&&/^\d+(?:\.\d+)?$/.test(String(i.value).trim())&&String(i.units).trim()==="%"&&+i.value>=3&&+i.value<5.7&&["Not flagged","Normal"].includes(i.flag))).map(r=>r.reported)).sort().at(-1)||""}
function fluDate(vaccines,asof){return (vaccines||[]).filter(v=>!v.removedWithNote&&["Historical / outside record","Administered onsite"].includes(v.status)&&/^(?:influenza(?: vaccine)?|flu vaccine|fluzone(?: high[- ]dose)?|fluarix|flulaval|afluria|flublok|fluad)$/i.test(String(v.name).trim())&&date(v.date)&&v.date<=asof).map(v=>v.date).sort().at(-1)||""}
function conditionMatch(r,p,bmi){const dx=(p.dx||[]).map(x=>String(x?.[0]||"").toUpperCase()),meds=(p.medications||[]).filter(x=>x.status==="Active").map(x=>String(x.name||"").toLowerCase()).join(" ");
 if(r.diabetes){if(dx.some(x=>/^E0[89]|^E1[013]/.test(x)))return false;if(!(Number.isFinite(bmi)&&bmi>=25)&&!dx.some(x=>/^E66/.test(x)))return null}
 if(r.id==="bp"&&dx.some(x=>/^I1[0-5]/.test(x)))return false;
 if(r.condition==="renal"&&!dx.some(x=>/^E0[89]|^E1[013]|^N18/.test(x)))return null;
 if(r.condition==="lithium"&&!/\blithium\b/.test(meds))return null;
 if(r.condition==="valproate"&&!/\b(valproate|valproic|divalproex|depakote)\b/.test(meds))return null;
 if(r.condition==="antipsychotic"&&!/\b(aripiprazole|olanzapine|quetiapine|risperidone|clozapine|haloperidol|ziprasidone|paliperidone|lurasidone|brexpiprazole|cariprazine|asenapine|chlorpromazine|iloperidone|lumateperone)\b/.test(meds))return null;
 return true;}
function rows(cfg,p,asof,{bmi=null,orders=[],vaccines=[],signedActions=[]}={}){cfg=settings(cfg);if(!cfg.enabled||!p||!date(asof))return [];const a=age(p.dob,asof),history=p.preventiveCareHistory||{},list=[];
 for(const r of RULES){if(!cfg.categories[r.cat])continue;const entry=normalizeEntry(r.id,history[r.id],asof),match=conditionMatch(r,p,bmi),ageMatch=a!==null&&a>=r.min&&a<=r.max;
  // Outside ordinary age criteria, retain clinician-confirmed exceptions only.
  if(r.id==="flu"&&date(p.dob)&&addMonths(p.dob,6)>asof)continue;if(!ageMatch&&a!==null&&!entry)continue;if(match===false&&!entry)continue;if(r.condition&&match===null&&!entry)continue;
  let status="Verify history",reason=a===null?"Date of birth needs verification":r.guidance,completed=entry?.completedOn||"",next=entry?.nextDue||"";
  const lastAction=(signedActions||[]).filter(x=>x.id===r.id&&ACTIONS.includes(x.action)&&date(x.reviewedOn)&&x.reviewedOn<=asof).sort((x,y)=>x.reviewedOn.localeCompare(y.reviewedOn)||String(x.recordedAt||"").localeCompare(String(y.recordedAt||""))).at(-1);
  if(lastAction?.action==="Outside completion verified"&&date(lastAction.completedOn)&&lastAction.completedOn<=asof&&lastAction.completedOn>completed){completed=lastAction.completedOn;next=""}
  if(r.id==="a1c"){const d=normalA1cDate(orders,asof);if(d>completed){completed=d;next=addMonths(d,36)}}
  if(r.id==="flu"){const d=fluDate(vaccines,asof);if(d>completed){completed=d;next=""}}
  if(entry?.eligibility==="Contraindication / precaution"){status="Precaution";reason=entry.details}
  else if(entry?.eligibility==="Not indicated"){status="Not indicated";reason=entry.details||"Clinician documented not indicated"}
  else if(entry?.eligibility==="Eligible"&&ageMatch&&match!==false){
   if(r.id==="flu"&&completed){const season=(+asof.slice(5,7)>=7?asof.slice(0,4):String(+asof.slice(0,4)-1))+"-07-01";next=addMonths(season,12);status=completed>=season?"Up to date":"Due";reason="Reviewed annual influenza season"}
   else if(completed){if(!next&&r.methods&&Number.isInteger(r.methods[entry.method]))next=addMonths(completed,r.methods[entry.method]);if(next){status=next<=asof?"Due":"Up to date";reason="Clinician-confirmed screening interval"}else if(r.once){status="Completed";reason="Verified prior completion; assess repeat risk"}else{status="Review interval";reason="Completion documented; verify individualized follow-up"}}
   else if(entry.history==="No prior completion verified"){status=r.vaccine&&!["flu","rzv"].includes(r.id)?"Review indication":"Due";reason=r.guidance}
   else status="Verify history";
  }else if(completed){reason="Prior result / administration documented; confirm eligibility and interval"}
  if(lastAction&&["Deferred","Patient declined","Contraindication / precaution","Not indicated"].includes(lastAction.action)&&(!entry||lastAction.reviewedOn>entry.reviewedOn||lastAction.reviewedOn===entry.reviewedOn&&String(lastAction.recordedAt||"")>=String(history[r.id]?.reviewedAt||""))){status=lastAction.action==="Contraindication / precaution"?"Precaution":lastAction.action;reason=lastAction.details}
  if(entry?.eligibility==="Eligible"&&!ageMatch&&status==="Verify history")reason="Outside routine age criteria; clinician-specific review required. "+r.guidance;
  list.push({...r,status,reason,completed,next,history:entry,lastAction});
 }
 return list;}
function noteText(v,asof){const actions=actionMap(v||{},asof);if(!actions)return "";const arr=Object.values(actions);return arr.length?"Preventive care & health maintenance:\n"+arr.map(x=>"- "+x.name+": "+x.action+(x.completedOn?" ("+x.completedOn+")":"")+". "+x.details).join("\n"):""}
return {VERSION,A,V,CATEGORIES,RULES,BY,ELIG,HIST,ACTIONS,settings,validSettings,normalizeEntry,entryMap,normalizeAction,actionMap,age,addMonths,date,rows,noteText};
});
