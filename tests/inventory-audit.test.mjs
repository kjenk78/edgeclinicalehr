import {test} from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {store}=await import("../lib/store.mjs");
const {saveRecords}=await import("../lib/api.mjs");
const {inventoryApi}=await import("../lib/inventory-audit.mjs");
const admin={kind:"admin",uid:"admin",role:"Administrator",name:"Admin"};
const sub={kind:"staff",uid:"sub",role:"Subadministrator",clinic:"c1",recordId:"substaff",name:"Subadmin"};
const clinician={kind:"staff",uid:"clin",role:"Clinician",clinic:"c1",recordId:"clinician",name:"Dr Example"};
const clerk={kind:"staff",uid:"clerk",role:"Front desk",clinic:"c1",recordId:"clerkstaff",name:"Test clerk"};
const patient={kind:"patient",uid:"patient",clinic:"c1",recordId:"p1"};
const record=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,clinic:item.clinic||item.id,patient:item.patient||"",data:JSON.stringify(item)}});
await store.commit([
 record("clinics",{id:"c1",name:"Test clinic",scheduling:{providers:[{name:"Dr Example",active:true}]}}),
 record("clinics",{id:"c2",name:"Other"}),
 record("staff",{clinic:"c1",id:"substaff",name:"Subadmin",role:"Subadministrator"}),
 record("staff",{clinic:"c1",id:"clinician",name:"Dr Example",role:"Clinician"}),
 record("staff",{clinic:"c1",id:"clerkstaff",name:"Test clerk",role:"Front desk",access:{grants:["inventory"]}}),
 record("patients",{clinic:"c1",id:"p1",name:"Fictional patient"}),
 record("stockItems",{clinic:"c1",id:"item",name:"Test tablets",strength:"Test",unit:"Tablet"}),
 record("stockLots",{clinic:"c1",id:"lot",item:"item",number:"L1",expiry:"2099-01-01"}),
 record("stockMoves",{clinic:"c1",id:"receipt",lot:"lot",kind:"Received",delta:100,reason:"Test invoice",at:"2026-12-20T12:00:00Z"}),
 record("notes",{clinic:"c1",id:"note",patient:"p1",provider:"Dr Example",status:"Draft"}),
 record("stockCounts",{clinic:"c1",id:"cnt1",status:"In progress",lines:[{lot:"lot",expected:100,counted:90}],startedAt:"2026-12-20T12:00:00Z"})
]);
const save=(me,coll,item)=>saveRecords(me,{upserts:[{coll,item}]});
const adj={clinic:"c1",id:"adj1",lot:"lot",kind:"Count adjustment",delta:-10,before:100,after:90,reason:"Verified damaged test stock",at:"2026-12-20T12:00:00Z"};
test("manual and count adjustments restricted and explanations mandatory",async()=>{
 await assert.rejects(save(clinician,"stockMoves",adj),{status:403});
 await assert.rejects(save(clerk,"stockMoves",adj),{status:403});
 await assert.rejects(save(sub,"stockMoves",{...adj,reason:"  "}),{status:400});
 await assert.rejects(save(sub,"stockMoves",{...adj,before:99,after:89}),{status:409});
 await save(sub,"stockMoves",adj);const r=JSON.parse((await store.get("records","stockMoves__adj1")).data);assert.equal(r.recordedByUid,"sub");assert.equal(r.after,90);
 await assert.rejects(save(admin,"stockMoves",{...adj,delta:0}),{status:403});
 await assert.rejects(saveRecords(admin,{deletes:[{coll:"stockMoves",id:"adj1"}]}),{status:403});
 const count={clinic:"c1",id:"cnt1",status:"Posted",lines:[{lot:"lot",expected:100,counted:90,postedDelta:-10}],reason:""};
 await assert.rejects(save(clinician,"stockCounts",count),{status:403});
 await assert.rejects(save(sub,"stockCounts",count),{status:400});
 await save(sub,"stockCounts",{...count,reason:"Test verification",postedAt:"2026-12-20T12:00:00Z"});
});
test("prescriber tied to encounter and actual handoff staff validated against clinic staff",async()=>{
 const d={clinic:"c1",id:"d1",patient:"p1",item:"item",lot:"lot",lotNumber:"L1",name:"Test tablets",quantity:5,unit:"Tablet",date:"2026-12-20",encounter:"note",provider:"Dr Example",dispensedById:"clerkstaff",dispenseStaffConfirmed:true};
 await assert.rejects(save(clinician,"dispenses",{...d,provider:"Forged prescriber"}),{status:400});
 await assert.rejects(save(clinician,"dispenses",{...d,dispensedById:"unavailable"}),{status:400});
 await assert.rejects(save(clinician,"dispenses",{...d,dispenseStaffConfirmed:false}),{status:400});
 await assert.rejects(save(clerk,"dispenses",d),{status:403});
 const m={clinic:"c1",id:"m1",lot:"lot",kind:"Visit dispense",delta:-5,reason:"Test supply",dispense:"d1",at:"2026-12-20T13:00:00Z"};
 await saveRecords(clinician,{upserts:[{coll:"dispenses",item:d},{coll:"stockMoves",item:m}]});
 const r=JSON.parse((await store.get("records","dispenses__d1")).data);assert.equal(r.prescriberStaffId,"clinician");assert.equal(r.dispensedByName,"Test clerk");assert.equal(r.recordedByUid,"clin");
 await assert.rejects(save(admin,"dispenses",{...d,quantity:2}),{status:403});
});
test("label request by authenticated staff separate from handoff and reports scope enforced",async()=>{
 await inventoryApi(clerk,"POST","label",new URLSearchParams(),{clinic:"c1",dispense:"d1",copies:1,size:"4x2"});
 const qs=new URLSearchParams({clinic:"c1",from:"2026-01-01",to:"2099-01-01"});
 const r=await inventoryApi(sub,"GET","report",qs);assert.equal(r.inventory[0].quantity,85);assert.equal(r.dispenses[0].prescriber,"Dr Example");assert.equal(r.labels[0].actorName,"Test clerk");assert.equal(r.labels[0].action,"Label print requested");
 await assert.rejects(inventoryApi(clerk,"GET","report",qs),{status:403});
 await assert.rejects(inventoryApi(patient,"GET","report",qs),{status:403});
 await assert.rejects(inventoryApi(sub,"GET","report",new URLSearchParams({clinic:"c2",from:"2026-01-01",to:"2099-01-01"})),{status:403});
});
