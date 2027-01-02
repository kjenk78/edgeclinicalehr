const test=require("node:test"),assert=require("node:assert/strict");
global.window=global;require("../dist/edge-rx-defaults.js");
const {matchChoice,regimenDefault,tabletCount,productRoute,ENAVVI_ROUTES:R,ENAVVI_FREQUENCIES:F}=window.EdgeRx._test;
const freq=v=>{const m=matchChoice(F,v,true);return m&&[F[m.index][0],m.rest]},route=v=>{const m=matchChoice(R,v);return m&&R[m.index][0]};
test("every eNavvi choice reads back as itself from the saved wording",()=>{for(const x of F)assert.deepEqual(freq(x[1]),[x[0],""]);for(const x of R)assert.equal(route(x[1]),x[0])});
test("existing directions keep the clinician's extra words, and unclear ones stay as typed",()=>{
  assert.deepEqual(freq("every morning with food for 14 days"),["Every morning (QAM)","with food for 14 days"]);
  assert.deepEqual(freq("every 4 to 6 hours as needed"),["Every 4–6 hours","as needed"]);
  assert.deepEqual(freq("Daily"),["Once daily (QD)",""]);assert.equal(route("Oral"),"Oral");
  for(const v of ["Take 1 tablet by mouth daily","every 4 hoursish","every 3 hours",""])assert.equal(freq(v),null);
  assert.equal(route("by mouth or as directed"),null);
});
const o=(x={})=>({name:"Drug 5 MG Oral Tablet",strength:"5 MG",method:"Take",dose:"1 tablet",route:"by mouth",frequency:"once daily",quantity:"30 tablets",daysSupply:30,status:"Signed • not sent",signedAt:"2026-12-01",...x}),D=(list,s="5 MG")=>regimenDefault(list,"Drug 5 MG Oral Tablet",s);
test("starting directions come only from this clinic's signed orders for the same drug and strength",()=>{
  assert.equal(D([o()]),null);assert.equal(D([o(),o()]).frequency,"once daily");assert.equal(D([o(),o()],"10 MG"),null);assert.equal(D([o(),o()],""),null);
  assert.equal(D([o(),o(),o({frequency:"twice daily"}),o({frequency:"twice daily"})]),null);
  assert.equal(D([o({status:"Draft",signedAt:""}),o()]),null);assert.equal(D([o({status:"Cancelled"}),o()]),null);assert.equal(D([o({fulfillment:"stock"}),o()]),null);
  assert.deepEqual([D([o(),o({quantity:"90 tablets",daysSupply:90})])].map(x=>[x.quantity,x.daysSupply])[0],["",""]);
});
test("a saved clinic standard wins once signed; the newest one is used",()=>{
  const two=[o(),o()];assert.equal(D([...two,o({rxStandard:true,frequency:"twice daily"})]).frequency,"twice daily");
  assert.equal(D([...two,o({rxStandard:true,frequency:"twice daily",status:"Draft",signedAt:""})]).frequency,"once daily");
  assert.equal(D([o({rxStandard:true,frequency:"at bedtime",signedAt:"2026-12-09"}),o({rxStandard:true})]).frequency,"at bedtime");
});
test("tablet counts cover plain daily schedules only",()=>{
  assert.equal(tabletCount("1 capsule","three times daily","30"),"90 capsules");assert.equal(tabletCount("1/2 tablet","once daily","30"),"15 tablets");assert.equal(tabletCount("1 tablet","every other day","30"),"15 tablets");assert.equal(tabletCount("1 tablet","every 72 hours","30"),"10 tablets");assert.equal(tabletCount("1 tablet","once weekly","28"),"4 tablets");
  for(const a of [["1 tablet","every 6 hours as needed","30"],["1 tablet","every 4 to 6 hours","30"],["5 mL","once daily","30"],["1-2 tablets","once daily","30"],["1 tablet","once daily",""],["1 tablet","as directed","30"]])assert.equal(tabletCount(...a),"");
});
test("route comes from the product name, never for injections",()=>{assert.equal(productRoute("pregabalin 150 MG Oral Capsule","150 MG"),"by mouth");assert.equal(productRoute("x Ophthalmic Solution",""),"in the eye(s)");assert.equal(productRoute("x 5 MG/ML Injection",""),"");assert.equal(productRoute("x",""),"")});
