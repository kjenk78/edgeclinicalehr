import {test} from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
const require=createRequire(import.meta.url);
const PN=require("../dist/psych-note.js");
const HH=require("../dist/health-history.js");
test("weight management health history fills past medical history",()=>{
  const r=HH.collect({hh_reason:"Weight loss","hh_heart__high_blood_pressure":"on","hh_heart__blood_clots_dvt_or_pe":"on","hh_medical__sleep_apnea":"on","hh_medical__hiv":"on","hh_medical__hepatitis":"on","hh_medical__diabetes_prediabetes":"on","hh_mental__depression":"on",hh_eatingDisorder:"No",hh_medStatus:"No current medications",hh_allergyStatus:"No known drug allergies"});
  const a=r.answers;assert.ok(a.heart.length>=1&&a.medical.length>=2,JSON.stringify([a.heart,a.medical]));
  const out=PN.prefill("wminit",HH.toIntake(a,{id:"i",at:"2026-12-01"}),{});
  assert.deepEqual(out.v.cv,["Hypertension","VTE"]);assert.deepEqual(out.v.resp,["OSA"]);
  assert.ok(out.v.psyo.includes("HIV")&&out.v.psyo.includes("Hepatitis")&&out.v.psyo.includes("Depression"));
  assert.match(out.v.pmhD,/diabetes or prediabetes/);
});
test("None known marks None reported only where nothing else is selected",()=>{
  const r=HH.collect({hh_reason:"x","hh_heart__none_known_no_history":"on","hh_medical__sleep_apnea":"on",hh_eatingDisorder:"No",hh_medStatus:"No current medications",hh_allergyStatus:"No known drug allergies"});
  const out=PN.prefill("wminit",HH.toIntake(r.answers,{id:"i",at:"2026-12-01"}),{});
  assert.deepEqual(out.v.cv,["None reported"]);assert.deepEqual(out.v.resp,["OSA"]);assert.equal(out.v.gi,undefined);
});
test("primary care intake maps HIV, hepatitis, STDs and None known",()=>{
  const pc={medical:["High blood pressure","HIV","Hepatitis","Sexually transmitted infection (STD)"]};
  const out=PN.prefill("pcinit",{pc,at:"2026-12-01"},{});
  assert.deepEqual(out.v.psyo,["HIV","Hepatitis","STDs"]);assert.deepEqual(out.v.cv,["Hypertension"]);
  const none=PN.prefill("pcinit",{pc:{medical:["None known"]},at:"2026-12-01"},{});
  assert.deepEqual(none.v.cv,["None reported"]);assert.deepEqual(none.v.neuro,["None reported"]);assert.deepEqual(none.v.psyo,["No significant history reported"]);
});
test("psychiatric intake maps HIV, hepatitis and STDs",()=>{
  const out=PN.prefill("init",{pi:{medical:["HIV","Hepatitis","Sexually transmitted infection (STD)","Cancer"]},at:"2026-12-01"},{});
  assert.deepEqual(out.v.medhx,["HIV","Hepatitis","STDs","Cancer"]);
});
test("orientation detail renders under Alert/oriented and reads as A&O xN in the note",()=>{
  const html=PN.render({tpl:"pcinit",fam:"pc",v:{pNeuro:["Alert/oriented"],pNeuro_ao:["Person","Time"]}},{pe:true},{part:"O"});
  assert.match(html,/name="psyao_pNeuro" value="Person" checked/);assert.match(html,/name="psyao_pNeuro" value="Place"(?! checked)/);
  const t=PN.text({tpl:"pcinit",fam:"pc",v:{pNeuro:["Alert/oriented","Strength intact"],pNeuro_ao:["Time","Person","Place","Situation"]}},"O");
  assert.match(t,/Alert and oriented x4 \(person, place, time, situation\), Strength intact/);
  const plain=PN.text({tpl:"pcinit",fam:"pc",v:{pNeuro:["Alert/oriented"]}},"O");assert.match(plain,/Alert\/oriented/);
  const unchecked=PN.text({tpl:"pcinit",fam:"pc",v:{pNeuro:["Strength intact"],pNeuro_ao:["Person"]}},"O");assert.doesNotMatch(unchecked,/oriented/);
});
