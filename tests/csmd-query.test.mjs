import {test} from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {store}=await import("../lib/store.mjs");
const {csmdQueryApi}=await import("../lib/csmd-query.mjs");
const row=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,clinic:item.clinic||item.id,patient:item.patient||"",data:JSON.stringify(item)}});
const provider={kind:"staff",uid:"clinician-user",clinic:"c1",recordId:"pstaff",role:"Clinician"};
const supervisor={kind:"staff",uid:"supervisor-user",clinic:"c1",recordId:"supervisor",role:"Supervisor"};
const clerk={kind:"staff",uid:"clerk",clinic:"c1",recordId:"clerk",role:"Front desk"};
const sub={kind:"staff",uid:"sub",clinic:"c1",recordId:"sub",role:"Subadministrator"};
await store.commit([
 row("clinics",{id:"c1",integrations:{csmdquery:{state:"Connected",vendor:"spoofed"}}}),
 row("clinics",{id:"c2"}),
 row("clinics",{id:"c3",access:{status:"Suspended"}}),
 row("staff",{id:"pstaff",clinic:"c1",name:"Fictional Clinician",role:"Clinician"}),
 row("staff",{id:"supervisor",clinic:"c1",name:"Fictional Supervisor",role:"Supervisor"}),
 row("staff",{id:"clerk",clinic:"c1",name:"Fictional Clerk",role:"Front desk",access:{grants:["inventory","reports"]}}),
 row("staff",{id:"sub",clinic:"c1",name:"Fictional Subadmin",role:"Subadministrator"}),
 row("staff",{id:"sub-provider",clinic:"c1",name:"Fictional Prescriber",role:"Subadministrator",isProvider:true}),
 row("staff",{id:"suspended",clinic:"c1",name:"Fictional Suspended",role:"Clinician",access:{status:"Suspended"}}),
 row("staff",{id:"c3clinician",clinic:"c3",name:"Fictional Clinician",role:"Clinician"}),
 row("patients",{id:"patient1",clinic:"c1",name:"TEST PATIENT NAME",dob:"2001-02-03"}),
 row("patients",{id:"patient2",clinic:"c2",name:"OTHER PATIENT NAME"}),
 row("patients",{id:"patient3",clinic:"c3",name:"SUSPENDED CLINIC PATIENT"}),
 row("notes",{id:"enc1",clinic:"c1",patient:"patient1",provider:"Fictional Clinician"}),
 row("notes",{id:"otherenc",clinic:"c1",patient:"patient1",provider:"Other clinician"}),
 row("notes",{id:"wrongpatient",clinic:"c1",patient:"other",provider:"Fictional Clinician"})
]);
const prepare=(me=provider,b={})=>csmdQueryApi(me,"POST","prepare",{clinic:"c1",patient:"patient1",...b});
test("provider-only, clinic-scoped CSMD entry point; role grants do not confer access",async()=>{
  await assert.rejects(prepare(clerk),{status:403});
  await assert.rejects(prepare(sub),{status:403});
  await assert.rejects(prepare({kind:"admin",uid:"organization",role:"Administrator"}),{status:403});
  await assert.rejects(prepare({kind:"patient",uid:"patient",clinic:"c1",recordId:"patient1"}),{status:403});
  await assert.rejects(prepare({...provider,recordId:"suspended"}),{status:403});
  await assert.rejects(prepare({...provider,role:"Supervisor"}),{status:403});
  await assert.rejects(prepare(provider,{clinic:"c2",patient:"patient2"}),{status:403});
  await assert.rejects(prepare(provider,{patient:"patient2"}),{status:404});
  await assert.rejects(prepare({...provider,clinic:"c3",recordId:"c3clinician"},{clinic:"c3",patient:"patient3"}),{status:403});
  assert.equal((await prepare(supervisor)).status,"not-connected");
  assert.equal((await prepare({...sub,recordId:"sub-provider"})).liveQuery,false);
});
test("never sends a query, never marks review complete, never honors spoofed configuration or supplied credentials",async()=>{
  const oldFetch=globalThis.fetch;globalThis.fetch=()=>{throw Error("External network must not be used")};
  try{
    const out=await prepare(provider,{encounter:"enc1"});
    assert.equal(out.sent,false);assert.equal(out.reviewed,false);assert.equal(out.status,"not-connected");assert.equal(out.providerPortal,"https://www.tncsmd.com/");assert.ok(!JSON.stringify(out).includes("TEST PATIENT NAME"));
    await assert.rejects(prepare(provider,{encounter:"otherenc"}),{status:403});
    await assert.rejects(prepare(provider,{encounter:"wrongpatient"}),{status:403});
    await assert.rejects(prepare(provider,{provider:"Other person",credentials:"FAKE"}),{status:400});
    await assert.rejects(csmdQueryApi(provider,"POST","retrieve",{clinic:"c1",patient:"patient1"}),{status:404});
    const records=await store.query("csmdQueryAudit",[["clinic","c1"]]);assert.equal(records.length,3);
    const last=records.find(r=>r.encounter==="enc1");assert.equal(last.actor,"clinician-user");assert.match(last.outcome,/no query transmitted/);assert.ok(!JSON.stringify(records).includes("2001-02-03"));assert.ok(!JSON.stringify(records).includes("TEST PATIENT NAME"));
    assert.equal((await store.query("records",[["coll","patients"]])).length,3);
    assert.equal(JSON.parse((await store.get("records","notes__enc1")).data).pdmp,undefined);
  }finally{globalThis.fetch=oldFetch}
});
test("organization administrator acts only as the clinician linked to their login",async()=>{
  const admin={kind:"admin",uid:"owner",email:"Owner@Example.invalid",role:"Administrator",clinic:"",recordId:""};
  await assert.rejects(prepare(admin),{status:403});
  await store.commit([row("staff",{id:"linked",clinic:"c1",name:"Linked Clinician",role:"Clinician",adminLink:"owner@example.invalid"}),row("notes",{id:"encL",clinic:"c1",patient:"patient1",provider:"Linked Clinician"})]);
  const r=await prepare(admin,{encounter:"encL"});assert.equal(r.status,"not-connected");assert.equal(r.sent,false);
  await assert.rejects(prepare(admin,{encounter:"enc1"}),{status:403});
  await assert.rejects(prepare({...admin,email:"someone@else.invalid"}),{status:403});
});
