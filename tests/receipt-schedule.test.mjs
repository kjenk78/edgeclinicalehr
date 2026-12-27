import {test} from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {store}=await import("../lib/store.mjs"),{saveRecords}=await import("../lib/api.mjs"),{inventoryApi}=await import("../lib/inventory-audit.mjs");
const admin={kind:"admin",uid:"admin",role:"Administrator",name:"Admin"};
const record=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,clinic:item.clinic||item.id,patient:"",data:JSON.stringify(item)}});
const c="c1",at="2026-12-20T12:00:00Z";
await store.commit([record("clinics",{id:c,name:"Test clinic"}),
 ...["a","b","d"].map(id=>record("stockItems",{clinic:c,id,name:"Test "+id,strength:"1 mg",unit:"Tablet",...(id==="a"?{bulk:true}:{})})),
 record("stockLots",{clinic:c,id:"la",item:"a",number:"A1",expiry:"2099-01-01"}),record("stockLots",{clinic:c,id:"va",item:"a",number:"A1",expiry:"2099-01-01",prep:{source:"la",size:10}}),
 record("stockLots",{clinic:c,id:"lb",item:"b",number:"B1",expiry:"2099-01-01"}),record("stockLots",{clinic:c,id:"ld",item:"d",number:"D1",expiry:"2099-01-01"}),
 {coll:"csmdCatalog",id:"cat-b",fields:{clinic:c,item:"b",schedule:"III"}}]);
const save=(coll,item)=>saveRecords(admin,{upserts:[{coll,item}]});
const receipt=(id,lot,extra={})=>({clinic:c,id,lot,kind:"Received",delta:10,reason:"Test",at,...extra});
test("a receipt keeps a valid schedule, supplier and invoice, and the record is permanent",async()=>{
 for(const bad of [{schedule:"I"},{schedule:"CIV"},{supplier:" "},{invoice:"x".repeat(201)}])await assert.rejects(save("stockMoves",receipt("bad","la",bad)),{status:400});
 const ok=receipt("ra","la",{schedule:"IV",supplier:"Wholesaler",invoice:"INV-1"});await save("stockMoves",ok);
 await assert.rejects(save("stockMoves",{...ok,schedule:"V"}),{status:403});
 await save("stockMoves",receipt("rb","lb",{schedule:"IV",supplier:"Wholesaler",invoice:"INV-2"}));
 await save("stockMoves",receipt("rd","ld"));
});
test("reports show the received schedule, flag a disagreement with CSMD, and never invent one",async()=>{
 const r=await inventoryApi(admin,"GET","report",new URLSearchParams({clinic:c,from:"2026-12-01",to:"2026-12-31"}));
 const by=(lot,form)=>r.inventory.find(x=>x.lot===lot&&(!form||x.form===form)).schedule;
 assert.equal(by("A1","Bulk"),"IV");assert.equal(by("A1","10-count vials"),"IV","vials carry their bottle's schedule");
 assert.equal(by("B1"),"III (received as IV, check)");assert.equal(by("D1"),"Unverified");
 const m=r.movements.find(x=>x.invoice==="INV-1");assert.equal(m.supplier,"Wholesaler");assert.equal(m.schedule,"IV");
});
test("a count records when it was taken and that cannot be changed later",async()=>{
 const count={clinic:c,id:"n1",status:"In progress",timing:"Close of business",startedAt:at,lines:[{lot:"la",expected:10,counted:10}]};
 await assert.rejects(save("stockCounts",{...count,timing:"Lunch"}),{status:400});await save("stockCounts",count);
 await assert.rejects(save("stockCounts",{...count,timing:"Opening of business"}),{status:403});
 await save("stockCounts",{clinic:c,id:"n0",status:"In progress",startedAt:at,lines:[{lot:"la",expected:10,counted:""}]});
 const r=await inventoryApi(admin,"GET","report",new URLSearchParams({clinic:c,from:"2026-12-01",to:"2026-12-31"}));
 assert.equal(r.counts.find(x=>x.id==="n1").timing,"Close of business");assert.equal(r.counts.find(x=>x.id==="n0").timing,"Not recorded");
});
