import {test,beforeEach} from "node:test";
import assert from "node:assert/strict";
import {loadMedicationEngine,medicationIntelligenceApi} from "../lib/medication-intelligence.mjs";
import {readAllergies,chartConditions,readPatient,_clearClassCache} from "../lib/medication-history-checks.mjs";
import {CONDITIONS,MESH,GROUPS,HISTORY_RULES,ALLERGY_FAMILIES,ALLERGY_NAMES} from "../lib/medication-history-rules.mjs";
const e=loadMedicationEngine(),admin={kind:"admin"};
const call=(action,body,o={})=>medicationIntelligenceApi(admin,"POST",action,{medications:[],...body},{pilot:true,...o});
const run=(drug,patient)=>call("screen",{candidate:{name:drug,status:"Proposed"},patient});
const sev=(drug,patient)=>run(drug,patient).alerts.map(a=>a.kind+":"+a.severity);
beforeEach(_clearClassCache);

test("every rule points at known drugs and conditions, and fires for each one",()=>{
  for(const v of Object.values(MESH))for(const k of v.split(" "))assert.ok(CONDITIONS[k],k);
  for(const [k,c] of Object.entries(CONDITIONS)){assert.ok(c.icd.length&&c.icd.every(x=>/^[A-Z][0-9A-Z]{0,5}$/.test(x)),k)}
  for(const [drug,keys] of HISTORY_RULES)for(const k of keys.split(" ")){
    assert.ok(CONDITIONS[k],drug+" "+k);
    for(const name of GROUPS[drug]||[drug]){const r=run(name,{dx:[[CONDITIONS[k].icd[0],"x"]]});assert.ok(r.alerts.some(a=>a.kind==="history"),name+" + "+k)}
  }
  for(const f of Object.values(ALLERGY_FAMILIES))for(const d of f.drugs)assert.ok(e.ingredientId(d));
  for(const [k,v] of Object.entries(ALLERGY_NAMES))assert.ok(readAllergies(k,e).entries[0]?.ids.length,k+" "+v);
});
test("diagnoses are matched by code, and unrelated diagnoses stay quiet",()=>{
  assert.deepEqual(sev("bupropion",{dx:[["G40.909","Epilepsy"]]}),["history:contraindicated"]);
  assert.deepEqual(sev("Ozempic",{dx:[["E31.22","MEN 2A"]]}),["history:contraindicated"]);
  assert.deepEqual(sev("lithium carbonate 300 MG Oral Capsule",{dx:[["N18.4","CKD 4"]]}),["history:major"]);
  assert.deepEqual(sev("phentermine hydrochloride 37.5 MG Oral Tablet",{dx:[["E11.9","Type 2 diabetes"]]}),["history:monitor"]);
  assert.deepEqual(sev("phentermine",{dx:[["N18.4","CKD 4"]]}),["history:major"]);
  assert.deepEqual(sev("bupropion",{dx:[["J06.9","Cold"],["Z00.00","Exam"]]}),[]);
  assert.deepEqual(sev("sertraline",{dx:[["F33.1","Depression"]]}),[]);
});
test("bupropion: bulimia and anorexia are contraindicated, other eating disorders ask which kind",()=>{
  for(const code of ["F50.00","F50.019","F50.20","F50.23","F50.2"])assert.deepEqual(sev("bupropion",{dx:[[code,"x"]]}),["history:contraindicated"],code);
  assert.deepEqual(sev("bupropion",{dx:[["F50.20","Bulimia nervosa","resolved"]]}),["history:contraindicated"]);
  for(const p of [{dx:[["F50.819","Binge eating disorder"]]},{dx:[["F50.9","Eating disorder"]]},{history:["Eating disorder"]}]){const a=run("bupropion",p).alerts;assert.deepEqual(a.map(x=>x.severity),["major"]);assert.match(a[0].review,/ever had bulimia or anorexia/)}
  assert.deepEqual(sev("bupropion",{dx:[["F50.20","Bulimia nervosa"]],history:["Eating disorder"]}),["history:contraindicated"]);
  assert.deepEqual(sev("Contrave",{history:["Other: bulimia in college"]}),["history:contraindicated"]);
});
test("resolved and inactive diagnoses still count, except conditions that are simply over",()=>{
  assert.match(run("bupropion",{dx:[["G40.909","Epilepsy","resolved"]]}).alerts[0].evidence[0],/resolved diagnosis/);
  assert.deepEqual(sev("lisinopril",{sex:"Female",age:60,dx:[["Z33.1","Pregnant","resolved"]]}),[]);
});
test("history-form answers are matched, broad answers say so, relatives are ignored",()=>{
  const a=run("bupropion",{history:["Seizures / epilepsy"]}).alerts[0];assert.equal(a.severity,"contraindicated");assert.match(a.evidence[0],/history form/);
  assert.match(run("phentermine",{history:["Heart disease"]}).alerts[0].review,/isn't specific/);
  assert.deepEqual(sev("bupropion",{history:["Other: mother had seizures","Other: no seizures"]}),[]);
  assert.deepEqual(sev("semaglutide",{history:["Thyroid disorder (non-cancer)","Cancer (other than thyroid)"]}),[]);
  assert.equal(chartConditions(readPatient({history:["Medullary thyroid cancer, personal or family history"]})).has("thyroidCancer"),false);
});
test("allergies: same drug, same family, cross-reaction, brands and combinations",()=>{
  for(const [allergy,drug,want] of [["Penicillin (rash)","amoxicillin","contraindicated"],["PCN","Augmentin","contraindicated"],["Augmentin","cephalexin","major"],["Keflex","cefdinir","contraindicated"],["Sulfa - hives","sulfamethoxazole 800 MG / trimethoprim 160 MG Oral Tablet","contraindicated"],["Bactrim","celecoxib","contraindicated"],["aspirin","ibuprofen","contraindicated"],["Codeine: nausea","oxycodone","major"],["lisinopril causes cough","enalapril","contraindicated"],["allergic to Zoloft since 2019","sertraline","contraindicated"]])
    assert.deepEqual(sev(drug,{allergies:allergy}).filter(x=>x.startsWith("allergy")),["allergy:"+want],allergy+" + "+drug);
  for(const [allergy,drug] of [["NKDA","amoxicillin"],["Penicillin","azithromycin"],["Sulfa","metformin"],["morphine sulfate","sulfamethoxazole"],["tolerates cephalexin","cephalexin"]])
    assert.deepEqual(sev(drug,{allergies:allergy}),[],allergy+" + "+drug);
});
test("allergy text that can't be read, or is missing, is reported",()=>{
  for(const t of ["","Not documented","unknown"])assert.equal(readAllergies(t,e).documented,false,t);
  for(const t of ["NKDA","None known","N/A","No known drug allergies","Denies"])assert.equal(readAllergies(t,e).none,true,t);
  assert.deepEqual(readAllergies("No known drug allergies; peanuts",e).unread,["peanuts"]);
  assert.deepEqual(readAllergies("tolerates cephalexin",e).unread,["tolerates cephalexin"]);
  assert.deepEqual(run("metformin",{allergies:"latex, rash"}).allergy,{documented:true,none:false,read:[],unread:["latex"]});
});
test("pregnancy status is asked for only when it could matter",()=>{
  assert.deepEqual(sev("topiramate",{sex:"Female",age:30}),["history:review"]);
  assert.deepEqual(sev("topiramate",{sex:"Female",age:70}),[]);assert.deepEqual(sev("topiramate",{sex:"Male",age:30}),[]);
  assert.deepEqual(sev("topiramate",{sex:"Female",age:null}),[]);
  assert.deepEqual(sev("lisinopril",{sex:"Female",age:30,dx:[["Z33.1","Pregnant"]]}),["history:contraindicated"]);
});
test("a skin gel is not treated like a pill",()=>assert.deepEqual(sev("diclofenac sodium 0.01 MG/MG Topical Gel",{dx:[["N18.4","CKD"]]}),["history:review"]));
test("reviewing a whole list checks each current medication; old callers still work",()=>{
  const meds=[{name:"bupropion",status:"Active"},{name:"metformin",status:"Active"},{name:"tramadol",status:"Discontinued"}];
  const r=medicationIntelligenceApi(admin,"POST","screen",{medications:meds,patient:{dx:[["G40.909","Epilepsy"]]}},{pilot:true});
  assert.deepEqual(r.alerts.map(a=>a.medications[0]),["bupropion"]);
  assert.equal(call("screen",{candidate:{name:"bupropion"}}).chart,null);
});
const rows=(id,list)=>({rxclassDrugInfoList:{rxclassDrugInfo:list.map(([classId,className,rx=id])=>({minConcept:{rxcui:rx},rxclassMinConceptItem:{classId,className}}))}});
test("the NLM lookup sends only a drug code, skips repeats and lists the rest",async()=>{
  const seen=[];const classFetch=async(u,o)=>{seen.push(String(u));assert.equal(o.body,undefined);return Response.json(rows("42347",[["D012640","Seizures"],["D004342","Drug Hypersensitivity"],["D003324","Coronary Artery Disease"],["D006528","Something rare"],["D001249","Asthma","999"]]))};
  const body={candidate:{name:"bupropion"},patient:{allergies:"PCN",age:44,dx:[["G40.909","Epilepsy"],["I25.10","CAD"]]}};
  const r=await call("contraindications",body,{classFetch});
  assert.deepEqual(r.alerts.map(a=>[a.conditions[0],a.severity]),[["Coronary Artery Disease","major"]]);
  assert.deepEqual(r.others[0].conditions,["Something rare"]);
  await call("contraindications",body,{classFetch});
  assert.deepEqual(seen,["https://rxnav.nlm.nih.gov/REST/rxclass/class/byRxcui.json?rxcui=42347&relaSource=MEDRT&relas=CI_with"]);
});
test("an NLM outage is reported and never looks like a clean result",async()=>{
  for(const classFetch of [async()=>{throw Error("down")},async()=>new Response("",{status:503}),async()=>new Response("<html>")]){
    _clearClassCache();const r=await call("contraindications",{candidate:{name:"bupropion"},patient:{}},{classFetch});
    assert.deepEqual([r.failed,r.alerts,r.others],[["bupropion"],[],[]]);
  }
});
test("the checks stay off without the setting and need clinical staff",()=>{
  assert.equal(medicationIntelligenceApi(admin,"POST","contraindications",{},{}).enabled,false);
  assert.throws(()=>medicationIntelligenceApi({kind:"staff",role:"Front desk"},"POST","contraindications",{},{pilot:true}),{status:403});
});
