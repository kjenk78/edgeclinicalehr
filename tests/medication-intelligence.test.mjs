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
