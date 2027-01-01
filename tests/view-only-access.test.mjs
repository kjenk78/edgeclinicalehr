import {test} from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {guardViewOnly:guard,saveRecords}=await import("../lib/api.mjs");
const {store}=await import("../lib/store.mjs");
const staff=(role,x={})=>({kind:"staff",role,clinic:"c1",uid:"u",recordId:"s1",...x});
const access=(viewGrants,grants=[])=>({status:"Active",grants,viewGrants});
test("view-only staff cannot save the records they may read",()=>{
  const note={id:"n1",p:"Original"};
  assert.equal(guard(access(["encounters"]),staff("Front desk"),"notes",{id:"n1",p:"Changed"},note),note);
  for(const [coll,view,role] of [["notes","encounters","Billing"],["nurseNotes","encounters","Front desk"],["orders","clinicalchart","Front desk"],["patientPayments","payments","Nurse"],["patientCredits","payments","Clinician"],["appointments","schedule","Billing"],["templates","templates","Front desk"]]){
    assert.throws(()=>guard(access([view]),staff(role),coll,{id:"x"},null),/view-only/,coll);
    assert.throws(()=>guard(access([view]),staff(role),coll,null,{id:"x"}),/view-only/,coll);
  }
  const a=guard(access(["schedule"]),staff("Billing"),"appointments",{id:"a",date:"2030-01-02",status:"Completed"},{id:"a",date:"2030-01-01",status:"Scheduled"});assert.deepEqual(a,{id:"a",date:"2030-01-01",status:"Completed"});
});
test("full grants, working roles and people without view-only access are unaffected",()=>{
  const next={id:"x",v:1};
  assert.equal(guard(access(["payments"],["payments"]),staff("Nurse"),"patientPayments",next,null),next);
  assert.equal(guard(access(["encounters"]),staff("Clinician"),"notes",next,{id:"x"}),next);
  assert.equal(guard(access([]),staff("Front desk"),"notes",next,{id:"x"}),next);
  assert.equal(guard(null,{kind:"admin"},"notes",next,null),next);
});
test("only an administrator can hand out view-only access, and saves are checked against the stored staff record",async()=>{
  const row=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,rid:item.id,clinic:item.clinic||item.id,patient:item.patient||"",data:JSON.stringify(item)}});
  const me={id:"s1",clinic:"c1",name:"S",role:"Front desk",email:"s@example.invalid",access:access(["encounters"])};
  await store.commit([row("clinics",{id:"c1",name:"C"}),row("staff",me),row("notes",{id:"n1",clinic:"c1",patient:"p1",p:"Original",dx:[]})]);
  await assert.rejects(()=>saveRecords(staff("Front desk"),{upserts:[{coll:"staff",item:{...me,access:access(["encounters","clinicalchart"])}}]}),/administrator/i);
  await saveRecords(staff("Front desk"),{upserts:[{coll:"notes",item:{id:"n1",clinic:"c1",patient:"p1",p:"Changed",dx:[]}}]});
  assert.equal(JSON.parse((await store.get("records","notes__n1")).data).p,"Original");
  await assert.rejects(()=>saveRecords(staff("Front desk"),{deletes:[{coll:"notes",id:"n1"}]}),/view-only/);
});
