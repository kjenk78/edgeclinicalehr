import {test} from "node:test";
import assert from "node:assert/strict";
import {loadMedicationEngine,medicationIntelligenceApi} from "../lib/medication-intelligence.mjs";
import {chooseListing,representativeNdc,strengthFits,prefillItem,_clearNdcCache} from "../lib/rx-ndc.mjs";
const engine=loadMedicationEngine(),day="20261225";
const listing=x=>({product_ndc:"11111-222",product_type:"HUMAN PRESCRIPTION DRUG",finished:true,dosage_form:"TABLET",marketing_category:"ANDA",listing_expiration_date:"20271231",dea_schedule:"CIV",labeler_name:"L",active_ingredients:[{name:"X",strength:"37.5 mg/1"}],openfda:{rxcui:["803353"],is_original_packager:[true]},packaging:[{package_ndc:"11111-222-01",description:"100 TABLET in 1 BOTTLE",sample:false}],...x});
const phen={name:"phentermine hydrochloride 37.5 MG Oral Tablet",strength:"37.5 MG Oral Tablet"},pick=(list,m=phen)=>chooseListing(list,engine.product(m),engine.get,day);
test("only an exact product name identifies a product",()=>{
  assert.equal(engine.product(phen).rxcui,"803353");
  for(const name of ["phentermine","Adipex-P","phentermine 37.5"])assert.equal(engine.product({name,strength:""}),null);
});
test("typed strength must agree with the product",()=>{
  assert.ok(strengthFits("37.5 MG Oral Tablet",phen.name));assert.ok(!strengthFits("15 mg",phen.name));assert.ok(!strengthFits("37.5 mg capsule",phen.name));
  const f="acetaminophen 300 MG / butalbital 50 MG / caffeine 40 MG / codeine phosphate 30 MG Oral Capsule [Fioricet with Codeine]";
  assert.ok(!strengthFits("200/50/40mg",f));assert.ok(strengthFits("300 MG / 50 MG / 40 MG / 30 MG Oral Capsule",f));
});
test("a listing that covers several strengths is accepted only for its own strength",()=>{
  // Real FDA pattern: 15 mg and 30 mg capsules listed under both product codes.
  const cap=(ndc,s)=>listing({product_ndc:ndc,dosage_form:"CAPSULE",active_ingredients:[{strength:s}],openfda:{rxcui:["900038","968766"]},packaging:[{package_ndc:ndc+"-30",description:"30 CAPSULE in 1 BOTTLE"}]}),list=[cap("76420-585","15 mg/1"),cap("76420-586","30 mg/1")];
  for(const [cui,want] of [["900038"],["968766"]].map(([c])=>[c,/\b15 MG/.test(engine.get(c).name)?"76420-585-30":"76420-586-30"]))assert.equal(chooseListing(list,engine.get(cui),engine.get,day).packageNdc,want);
});
test("form, expiry, samples, animal drugs and unapproved matches are excluded; manufacturer listing preferred",()=>{
  assert.equal(pick([listing()]).ndc,"11111022201");
  for(const bad of [{dosage_form:"CAPSULE"},{dosage_form:"TABLET, EXTENDED RELEASE"},{listing_expiration_date:"20261231",marketing_end_date:"20261201"},{listing_expiration_date:"20261225"},{product_type:"BULK INGREDIENT"},{finished:false},{active_ingredients:[{strength:"37.5 mg/1"},{strength:"10 mg/1"}]},{openfda:{rxcui:["1"]}},{packaging:[{package_ndc:"11111-222-01",sample:true}]},{packaging:[{package_ndc:"bad"}]}])assert.equal(pick([listing(bad)]),null,JSON.stringify(bad));
  assert.equal(pick([listing({product_ndc:"00001-001",openfda:{rxcui:["803353"]},packaging:[{package_ndc:"00001-001-01"}]}),listing()]).packageNdc,"11111-222-01");
});
test("lookup sends only the drug code, caches, and never guesses when FDA is down",async()=>{
  _clearNdcCache();const urls=[];const ok=async u=>{urls.push(String(u));return Response.json({results:[listing()]})};
  assert.equal((await representativeNdc(engine,phen,async()=>{throw Error("down")})).status,"unavailable");
  const r=await representativeNdc(engine,phen,ok);assert.equal(r.packageNdc,"11111-222-01");await representativeNdc(engine,phen,ok);assert.equal(urls.length,1);
  assert.match(decodeURIComponent(urls[0]),/rxcui:"803353"/);
  assert.deepEqual(await representativeNdc(engine,{...phen,strength:"15 mg"},ok),{status:"none",reason:"strength"});assert.equal(urls.length,1);
  _clearNdcCache();assert.equal((await medicationIntelligenceApi({kind:"admin"},"POST","ndc",phen,{engine,fetchImpl:ok})).status,"found");
  assert.throws(()=>medicationIntelligenceApi({kind:"patient"},"POST","ndc",phen,{engine}),{status:403});_clearNdcCache();
});
test("prefill item keeps directions intact and omits uncertain quantities",()=>{
  const r={quantity:"30 tabs",refills:0,dose:"1 tab",route:"by mouth",frequency:"every morning",indication:"Obesity (E66.9); Anxiety (F41.1)"},code={ndc:"1",solid:true};
  assert.deepEqual(prefillItem(r,code),{ndc:"1",rx:{quantity:30,refills:0,directions:"1 tab by mouth every morning",diagnosisCode:"E66.9",daw:false}});
  assert.equal(prefillItem({...r,frequency:"Take 1 tablet daily"},code).rx.directions,"Take 1 tablet daily");
  for(const x of [prefillItem(r,{ndc:"1",solid:false}),prefillItem({...r,quantity:"1/2"},code),prefillItem({...r,quantity:"thirty"},code)])assert.equal("quantity" in x.rx,false);
});
test("method leads the directions sent to eNavvi, without repeating a verb",()=>{
  const d=r=>prefillItem(r,{ndc:"1"}).rx.directions,base={method:"Take",dose:"1 capsule",route:"by mouth",frequency:"three times daily"};
  assert.equal(d(base),"Take 1 capsule by mouth three times daily");assert.equal(d({...base,method:""}),"1 capsule by mouth three times daily");
  assert.equal(d({...base,frequency:"Take 1 capsule at night"}),"Take 1 capsule at night");assert.equal(d({...base,dose:"Take 2 capsules"}),"Take 2 capsules by mouth three times daily");
});
