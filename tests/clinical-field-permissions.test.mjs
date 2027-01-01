import {test} from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {protectClinicalFields:guard,saveRecords}=await import("../lib/api.mjs");
const {store}=await import("../lib/store.mjs");
const staff=(role,x={})=>({kind:"staff",role,clinic:"c1",uid:"u-"+role,recordId:"s1",...x});
const prior={id:"p1",clinic:"c1",name:"Fictional",dx:[["E11.9","Type 2 diabetes"],["I10","Hypertension"]],primaryDx:"E11.9",allergies:"Penicillin",allergyList:{nkda:false,items:["Penicillin"],other:""},intakes:[]};
const change=()=>({...structuredClone(prior),dx:[["Z00.00","Changed"]],primaryDx:"Z00.00",allergies:"Latex",allergyList:{nkda:false,items:["Latex"],other:""},phone:"555-0100"});
const run=(me,p=prior,next=change())=>{guard(next,p&&structuredClone(p),me,"patients");return next};
test("only clinicians change diagnoses; nurses and supervising physicians also change allergies",()=>{
  for(const me of [{kind:"admin"},staff("Clinician"),staff("Subadministrator",{isProvider:true})]){const r=run(me);assert.equal(r.primaryDx,"Z00.00");assert.equal(r.dx[0][0],"Z00.00");assert.equal(r.allergies,"Latex")}
  for(const role of ["Nurse","Supervisor"]){const r=run(staff(role));assert.deepEqual(r.dx,prior.dx);assert.equal(r.primaryDx,"E11.9");assert.equal(r.allergies,"Latex");assert.deepEqual(r.allergyList.items,["Latex"])}
  for(const me of [staff("Front desk"),staff("Billing"),staff("General supervisor"),staff("Subadministrator"),{kind:"patient",clinic:"c1",recordId:"p1"}]){const r=run(me);assert.deepEqual(r.dx,prior.dx);assert.equal(r.primaryDx,"E11.9");assert.equal(r.allergies,"Penicillin");assert.deepEqual(r.allergyList,prior.allergyList);assert.equal(r.phone,"555-0100")}
});
test("a new patient intake can fill an open allergy record but never replaces a clinical entry",()=>{
  const me={kind:"patient",clinic:"c1",recordId:"p1"},intake={id:"i1",allergies:"Latex"},next=x=>({...x,allergies:"Latex",allergiesSource:"Patient reported",intakes:[intake]});
  const open={...prior,allergies:"Not documented"};delete open.allergyList;
  assert.equal(run(me,open,next(open)).allergies,"Latex");
  assert.equal(run(staff("Front desk"),{...open,allergies:"Dust",allergiesSource:"Patient reported"},next(open)).allergies,"Latex");
  assert.equal(run(me,prior,next(prior)).allergies,"Penicillin");
  assert.equal(run(me,{...open,intakes:[intake]},next(open)).allergies,"Not documented");
  assert.equal(run(me,open,{...next(open),allergies:"Something else"}).allergies,"Not documented");
});
test("new charts and notes from other staff start without a diagnosis or allergy entry",()=>{
  const r=run(staff("Front desk"),null);assert.deepEqual(r.dx,[]);assert.equal(r.primaryDx,undefined);assert.equal(r.allergies,"Not documented");assert.equal(r.allergyList,undefined);
  const n={dx:[["I10","X"]]};guard(n,null,staff("Nurse"),"notes");assert.deepEqual(n.dx,[]);
  const m={dx:[]};guard(m,{dx:prior.dx},staff("Nurse"),"notes");assert.deepEqual(m.dx,prior.dx);
});
test("the server applies the rule when records are saved",async()=>{
  const row=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,rid:item.id,clinic:item.clinic||item.id,patient:coll==="patients"?item.id:"",data:JSON.stringify(item)}});
  await store.commit([row("clinics",{id:"c1",name:"C"}),row("staff",{id:"s1",clinic:"c1",name:"S",role:"Nurse"}),row("patients",prior)]);
  const saved=async()=>JSON.parse((await store.get("records","patients__p1")).data);
  await saveRecords(staff("Nurse"),{upserts:[{coll:"patients",item:change()}]});let r=await saved();assert.equal(r.allergies,"Latex");assert.equal(r.primaryDx,"E11.9");
  await saveRecords(staff("Front desk"),{upserts:[{coll:"patients",item:{...change(),allergies:"None"}}]});r=await saved();assert.equal(r.allergies,"Latex");assert.deepEqual(r.dx,prior.dx);
  await saveRecords(staff("Clinician"),{upserts:[{coll:"patients",item:change()}]});assert.equal((await saved()).primaryDx,"Z00.00");
});

test("resolved and inactive diagnoses follow the same rule as active ones",()=>{
  const was={...structuredClone(prior),dxPast:[{id:"a",code:"J06.9",label:"Cold",status:"Resolved",date:"2026-01-01"}]},next={...structuredClone(was),dxPast:[]};
  const out=me=>{const r=structuredClone(next);guard(r,was,me,"patients");return r.dxPast.length};
  assert.equal(out(staff("Clinician")),0);for(const role of ["Nurse","Supervisor","Front desk","Billing"])assert.equal(out(staff(role)),1,role);
});
