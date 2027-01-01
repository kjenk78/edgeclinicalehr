import {test} from "node:test";
import assert from "node:assert/strict";
import {loadMedicationEngine,medicationIntelligenceApi} from "../lib/medication-intelligence.mjs";
const engine=loadMedicationEngine(),admin={kind:"admin"};
const med=(name,status="Active",strength="")=>({name,status,strength});
test("versioned, checksum-verified catalog supports real generic, brand, product and combination search",()=>{
  assert.equal(engine.metadata.release,"2026-12-07");
  assert.equal(engine.metadata.recordCount,34653);
  assert.equal(engine.search("metformin")[0].name,"metformin");
  assert.ok(engine.search("metformin").some(m=>m.name==="metformin hydrochloride 500 MG Oral Tablet"));
  assert.equal(engine.search("Prozac")[0].name,"Prozac");
  assert.ok(engine.search("Tylenol").some(m=>m.tty==="SBD"));
  assert.deepEqual(engine.resolve(med("acetaminophen 325 MG / oxycodone hydrochloride 5 MG Oral Tablet")).ingredients,["161","7804"]);
  assert.ok(engine.search("metformim").some(m=>m.name==="metformin"&&m.approximate));
  assert.deepEqual(engine.search("m"),[]);
  assert.equal(engine.resolve(med("metformim")),null);
});
test("brand to generic, symmetric matching and final product precision",()=>{
  const check=(a,b,id)=>assert.ok(engine.screen([med(a),med(b)]).alerts.some(x=>x.id===id),a+" + "+b);
  check("Prozac","tramadol","ddi-fluoxetine-tramadol");
  check("tramadol","fluoxetine 20 MG Oral Capsule [Prozac]","ddi-fluoxetine-tramadol");
  check("warfarin","ibuprofen","ddi-warfarin-nsaid");
  check("clarithromycin","simvastatin","ddi-clarithromycin-statin");
  check("24 HR isosorbide mononitrate 30 MG Extended Release Oral Tablet","sildenafil","ddi-sildenafil-nitrate");
  assert.equal(engine.screen([med("isosorbide"),med("sildenafil")]).alerts.length,0);
  assert.equal(engine.screen([med("dimethyl isosorbide"),med("sildenafil")]).alerts.length,0);
});
test("duplicate active ingredient in combination products, unknowns, and past medication exclusion",()=>{
  const r=engine.screen([med("acetaminophen 325 MG / oxycodone hydrochloride 5 MG Oral Tablet"),med("Tylenol"),med("Unmapped compounded product"),med("warfarin","Discontinued")]);
  assert.equal(r.alerts.filter(x=>x.id==="ingredient-overlap").length,1);
  assert.equal(r.unresolved.length,1);assert.equal(r.screened,3);assert.equal(r.coverage,"limited-draft");
  assert.equal(engine.screen([med("tramadol","Historical")],med("Prozac","Proposed")).alerts.length,0);
  assert.equal(engine.screen([med("tramadol","On hold")],med("Prozac","Proposed")).alerts.length,1);
});
test("candidate-only screening and honest empty result",()=>{
  const r=engine.screen([med("Prozac"),med("tramadol")],med("metformin","Proposed"));
  assert.equal(r.alerts.length,0);assert.equal(r.coverage,"limited-draft");assert.equal(r.ruleStatus,"draft-clinician-review-required");
});
test("same-origin API is staff gated, capped, and screening is disabled by default",()=>{
  const call=(me,action,body,opts={})=>medicationIntelligenceApi(me,"POST",action,body,{engine,...opts});
  for(const me of [{kind:"patient"},{kind:"staff",role:"Billing"},null])assert.throws(()=>call(me,"search",{query:"met"}),{status:403});
  assert.throws(()=>medicationIntelligenceApi(admin,"GET","search",null,{engine}),{status:405});
  assert.equal(call(admin,"search",{query:"met"}).screeningPilot,false);
  assert.equal(call(admin,"screen",{medications:[]}).enabled,false);
  assert.equal(call(admin,"screen",{medications:[med("metformin")]},{pilot:true}).enabled,true);
  assert.throws(()=>call(admin,"search",{query:"a".repeat(181)}),{status:400});
  assert.throws(()=>call(admin,"screen",{medications:Array(101).fill(med("metformin"))},{pilot:true}),{status:400});
});
test("every draft rule and class maps to the catalog, cites DailyMed and fires in both directions",async()=>{
  const {readFileSync}=await import("node:fs");
  const set=JSON.parse(readFileSync(new URL("../lib/medication-data/rules.json",import.meta.url),"utf8"));
  assert.equal(set.status,"draft-clinician-review-required");
  assert.equal(new Set(set.rules.map(r=>r.id)).size,set.rules.length);
  for(const r of set.rules){
    assert.match(r.source,/^https:\/\/dailymed\.nlm\.nih\.gov\/dailymed\/(drugInfo|lookup)\.cfm\?setid=[0-9a-f-]{36}$/);
    assert.ok(["contraindicated","major","monitor"].includes(r.severity)&&r.section&&r.risk&&r.review,r.id);
    for(const a of r.left)for(const b of r.right)for(const pair of [[a,b],[b,a]])
      assert.equal(engine.screen(pair.map(n=>med(n))).alerts.filter(x=>x.id===r.id).length,1,r.id+": "+pair.join(" + "));
  }
  for(const c of set.classes)assert.ok(engine.screen([med(c.members[0]),med(c.members[1])]).alerts.some(x=>x.id==="class-"+c.id),c.id);
});
test("behavioral health and weight-management rules match brands and salts without unrelated alerts",()=>{
  const ids=(...names)=>engine.screen(names.map(n=>med(n))).alerts.map(a=>a.id);
  for(const [a,b,id] of [["Zoloft","Nardil","ddi-maoi-ssri"],["Effexor","linezolid","ddi-maoi-snri"],["Adderall","Parnate","ddi-maoi-amphetamine"],["Xanax","Percocet","ddi-benzodiazepine-opioid"],["Lithobid","hydrochlorothiazide","ddi-lithium-diuretic"],["lithium carbonate","lisinopril","ddi-lithium-raas"],["lithium carbonate 300 MG Oral Capsule","ibuprofen","ddi-lithium-nsaid"],["Lamictal","Depakote","ddi-lamotrigine-valproate"],["Contrave","Suboxone","ddi-naltrexone-opioid"],["Wegovy","glipizide","ddi-glp1-insulin-secretagogue"],["Cymbalta","fluvoxamine","ddi-duloxetine-cyp1a2"],["duloxetine","amitriptyline","ddi-duloxetine-tca"],["Zoloft","Advil","ddi-serotonergic-bleeding"]])
    assert.ok(ids(a,b).includes(id),a+" + "+b+" => "+ids(a,b));
  assert.deepEqual(ids("sertraline","escitalopram"),["class-ssri-snri"]);
  assert.deepEqual(ids("Zoloft","sertraline"),["ingredient-overlap"]);
  assert.deepEqual(ids("sertraline","metformin"),[]);
  assert.deepEqual(ids("lamotrigine","lithium carbonate"),[]);
});
