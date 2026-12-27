import {test} from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {protectMedications,saveRecords,loadDb}=await import("../lib/api.mjs");
const {store}=await import("../lib/store.mjs");
const m=id=>({id,name:id}),gone=id=>({id:"x-"+id,kind:"medication",item:m(id)}),ids=x=>x.medications.map(y=>y.id);
const clin={kind:"staff",role:"Clinician",clinic:"c1"},sub={kind:"staff",role:"Subadministrator",clinic:"c1"},admin={kind:"admin"};
test("only administrators remove a medication, and a stale chart can't bring one back",()=>{
  let item={medications:[m("a")]};protectMedications(item,{medications:[m("a"),m("b")]},clin);assert.deepEqual(ids(item),["a","b"]);
  item={medications:[m("a"),m("b"),m("new")],removedRecords:[]};protectMedications(item,{medications:[m("a")],removedRecords:[gone("b")]},clin);assert.deepEqual(ids(item),["a","new"]);assert.equal(item.removedRecords.length,1);
  const remove=me=>{const x={medications:[m("a")],removedRecords:[gone("b")]};protectMedications(x,{medications:[m("a"),m("b")]},me);return x};
  assert.deepEqual(ids(remove(admin)),["a"]);assert.deepEqual(ids(remove(sub)),["a","b"]);assert.equal(remove(sub).removedRecords,undefined);
});
test("an administrator's removal must be recorded, and restore works",()=>{
  let item={medications:[]};protectMedications(item,{medications:[m("a")]},admin);assert.deepEqual(ids(item),["a"]);
  item={medications:[]};protectMedications(item,{medications:[],removedRecords:[gone("a")]},admin);assert.equal(item.removedRecords.length,1);
  item={medications:[m("a")],removedRecords:[]};protectMedications(item,{medications:[],removedRecords:[gone("a")]},admin);assert.deepEqual([ids(item),item.removedRecords],[["a"],[]]);
});
test("deleted entries are visible to administrators only; staff can't delete prescription records",async()=>{
  const row=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,rid:item.id,clinic:item.clinic||item.id,patient:coll==="patients"?item.id:item.patient||"",data:JSON.stringify(item)}});
  await store.commit([row("clinics",{id:"c1",name:"C"}),row("staff",{id:"s1",clinic:"c1",name:"S",role:"Clinician"}),row("patients",{id:"p1",clinic:"c1",name:"P",portalAccess:{status:"Enabled"},medications:[],removedRecords:[gone("b")]}),row("rxOrders",{id:"r1",clinic:"c1",patient:"p1",name:"X",status:"Draft"})]);
  const view=async me=>(await loadDb(me)).patients.find(p=>p.id==="p1").removedRecords;
  const staff={...clin,uid:"u1",recordId:"s1"};
  assert.equal((await view(admin)).length,1);assert.equal(await view(sub),undefined);assert.equal(await view(staff),undefined);assert.equal(await view({kind:"patient",clinic:"c1",recordId:"p1"}),undefined);
  for(const me of [staff,{...sub,uid:"u2",recordId:"s1"}])await assert.rejects(saveRecords(me,{upserts:[],deletes:[{coll:"rxOrders",id:"r1"}]}),{status:403});
  await saveRecords({...admin,uid:"u3"},{upserts:[],deletes:[{coll:"rxOrders",id:"r1"}]});assert.equal(await store.get("records","rxOrders__r1"),null);
});
