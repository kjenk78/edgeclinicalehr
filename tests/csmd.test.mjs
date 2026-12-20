import {test} from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";
process.env.EDGE_AUTH="mock";
const {store}=await import("../lib/store.mjs");
const {csmdApi,buildTestFile}=await import("../lib/csmd.mjs");
const admin={uid:"a",kind:"admin"},sub={uid:"b",kind:"staff",role:"Subadministrator",clinic:"c1"};
const row=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,clinic:item.clinic,data:JSON.stringify(item)}});
const stock={id:"s1",clinic:"c1",name:"Fictional product",strength:"10 units"};
const dispense={id:"d1",clinic:"c1",item:"s1",date:"2026-12-20",name:"Fictional product",quantity:1,patient:"PRIVATE-PATIENT",lot:"l1"};
await store.commit([row("clinics",{id:"c1",clinic:"c1"}),row("clinics",{id:"c2",clinic:"c2"}),row("clinics",{id:"c3",clinic:"c3",access:{status:"Suspended"}}),row("stockItems",stock),row("dispenses",dispense)]);
const get=(me=admin,clinic="c1",date="2026-12-20")=>csmdApi(me,"GET","status",new URLSearchParams({clinic,date}));
const post=(action,body,me=admin)=>csmdApi(me,"POST",action,new URLSearchParams(),{clinic:"c1",...body});
test("clinic-scoped administrator access, suspended and all other users denied",async()=>{
  assert.equal((await get(sub)).mode,"test-only");
  await assert.rejects(get(sub,"c2"),{status:403});
  await assert.rejects(get({kind:"patient",uid:"p"}),{status:403});
  await assert.rejects(get({kind:"staff",role:"Clinician",uid:"d",clinic:"c1"}),{status:403});
  await assert.rejects(get(admin,"c3"),{status:403});
  assert.equal((await get(admin,"c2")).events.length,0);
});
test("unclassified is flagged and cannot be reviewed, dates validated",async()=>{
  const r=await get();assert.equal(r.events[0].status,"Classification needed");assert.equal(r.liveTransmission,false);
  assert.ok(!JSON.stringify(r).includes("PRIVATE-PATIENT"));
  await assert.rejects(post("review",{dispense:"d1",disposition:"confirmed",confirmed:true}),{status:409});
  await assert.rejects(get(admin,"c1","2026-02-30"),{status:400});
  await assert.rejects(post("catalog",{item:"s1",schedule:"II",ndc:"bad",confirmed:true}),{status:400});
});
test("catalog and supply review are explicit, audited, and invalidated on source edits",async()=>{
  await post("catalog",{item:"s1",schedule:"II",ndc:"00000000000",confirmed:true},sub);
  assert.equal((await get()).events[0].status,"Actual supply needs review");
  await post("review",{dispense:"d1",disposition:"confirmed",confirmed:true});
  assert.equal((await get()).events[0].status,"Confirmed supply · reporting fields needed");
  assert.equal((await store.query("csmdAudit",[["clinic","c1"]])).length,2);
  await store.commit([row("dispenses",{...dispense,quantity:2})]);
  assert.equal((await get()).events[0].status,"Actual supply needs review");
  await store.commit([row("dispenses",{...dispense,void:true})]);
  assert.equal((await get()).events[0].status,"Void / correction review");
  await assert.rejects(post("review",{dispense:"d1",disposition:"confirmed",confirmed:true}),{status:409});
});
test("synthetic files are T only with internally consistent segment counts and never include stored data",async()=>{
  for(const kind of ["dispense","zero"]){
    const r=buildTestFile(kind,new Date("2026-12-20T12:00:00Z"));
    assert.ok(r.testOnly);assert.match(r.filename,/SYNTHETIC-TEST-ONLY/);
    const segs=r.content.trim().split("\n").map(x=>x.slice(0,-1).split("*"));
    assert.equal(segs[0][7],"T");assert.equal(segs.at(-1)[1],segs[0][2]);
    assert.equal(Number(segs.at(-1)[2]),segs.length);
    assert.equal(Number(segs.at(-2)[1]),segs.length-3);
    assert.ok(!r.content.includes("PRIVATE-PATIENT"));
  }
  await assert.rejects(csmdApi(admin,"POST","send",new URLSearchParams(),{clinic:"c1"}),{status:404});
});
