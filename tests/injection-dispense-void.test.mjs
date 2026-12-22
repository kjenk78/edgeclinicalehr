import {test} from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {store}=await import("../lib/store.mjs");
const {saveRecords}=await import("../lib/api.mjs");

// Fictional data only.
const admin={kind:"admin",uid:"admin",role:"Administrator",name:"Admin"};
const clinician={kind:"staff",uid:"clin",role:"Clinician",clinic:"c1",recordId:"clinician",name:"Test Provider"};
const clerk={kind:"staff",uid:"clerk",role:"Front desk",clinic:"c1",recordId:"clerkstaff",name:"Test clerk"};
const record=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,clinic:item.clinic||item.id,patient:coll==="patients"?item.id:item.patient||"",data:JSON.stringify(item)}});
const dispense={clinic:"c1",id:"d1",patient:"p1",encounter:"note",date:"2026-12-21",item:"glp",lot:"glot",name:"Test GLP",strength:"Test",lotNumber:"G1",expiry:"2099-01-01",quantity:1,unit:"Package",dose:"7.5 mg",route:"SubQ",frequency:"weekly",indication:"Test",provider:"Test Provider",void:null,dispensedByName:"Server added"};
await store.commit([
 record("clinics",{id:"c1",name:"Test clinic"}),
 record("staff",{clinic:"c1",id:"clinician",name:"Test Provider",role:"Clinician"}),
 record("staff",{clinic:"c1",id:"clerkstaff",name:"Test clerk",role:"Front desk"}),
 record("patients",{clinic:"c1",id:"p1",name:"Test Patient",vaccines:[]}),
 record("stockItems",{clinic:"c1",id:"b12",name:"Test cyanocobalamin",strength:"1000 mcg/mL",unit:"mL"}),
 record("stockLots",{clinic:"c1",id:"blot",item:"b12",number:"B1",expiry:"2099-01-01"}),
 record("stockLots",{clinic:"c1",id:"oldlot",item:"b12",number:"OLD",expiry:"2020-01-01"}),
 record("stockMoves",{clinic:"c1",id:"r1",lot:"blot",kind:"Received",delta:10,reason:"Test invoice"}),
 record("stockMoves",{clinic:"c1",id:"r2",lot:"oldlot",kind:"Received",delta:10,reason:"Test invoice"}),
 record("stockItems",{clinic:"c1",id:"glp",name:"Test GLP",strength:"Test",unit:"Package"}),
 record("stockLots",{clinic:"c1",id:"glot",item:"glp",number:"G1",expiry:"2099-01-01"}),
 record("stockMoves",{clinic:"c1",id:"r3",lot:"glot",kind:"Received",delta:5,reason:"Test invoice"}),
 record("stockMoves",{clinic:"c1",id:"m-d1",lot:"glot",kind:"Visit dispense",delta:-1,reason:"Test",dispense:"d1"}),
 record("dispenses",dispense)
]);
const balance=async lot=>(await store.query("records",[["clinic","c1"],["coll","stockMoves"]])).map(r=>JSON.parse(r.data)).filter(m=>m.lot===lot).reduce((a,m)=>a+m.delta,0);
const injection=(id,qty=1,lot="blot")=>({clinic:"c1",id:"p1",name:"Test Patient",vaccines:[{id,kind:"Injection",status:"Administered onsite",stockLot:lot,quantity:qty,name:"Test cyanocobalamin 1000 mcg/mL",lot:"B1"}]});
const use=(id,vaccine,qty=1,lot="blot")=>({clinic:"c1",id,lot,kind:"Administered onsite",delta:-qty,reason:"Injection administered onsite",vaccine,patient:"p1"});

test("injection from stock deducts once with its matching record", async()=>{
 await saveRecords(clinician,{upserts:[{coll:"patients",item:injection("v1")},{coll:"stockMoves",item:use("u1","v1")}]});
 assert.equal(await balance("blot"),9);
 await assert.rejects(saveRecords(clinician,{upserts:[{coll:"patients",item:injection("v1")},{coll:"stockMoves",item:use("u2","v1")}]}),{status:409});
});

test("injection stock use is refused without a matching record, from expired lots or by non-clinical staff", async()=>{
 await assert.rejects(saveRecords(clinician,{upserts:[{coll:"stockMoves",item:use("u3","missing")}]}),{status:400});
 await assert.rejects(saveRecords(clinician,{upserts:[{coll:"patients",item:injection("v2",2)},{coll:"stockMoves",item:use("u4","v2",1)}]}),{status:400});
 await assert.rejects(saveRecords(clinician,{upserts:[{coll:"patients",item:injection("v3",1,"oldlot")},{coll:"stockMoves",item:use("u5","v3",1,"oldlot")}]}),{status:400});
 await assert.rejects(saveRecords(clerk,{upserts:[{coll:"patients",item:injection("v4")},{coll:"stockMoves",item:use("u6","v4")}]}),{status:403});
 await assert.rejects(saveRecords(clinician,{upserts:[{coll:"patients",item:injection("v5",99)},{coll:"stockMoves",item:use("u7","v5",99)}]}),{status:409});
});

test("a posted dispense can only gain a void marker; other edits stay locked", async()=>{
 await assert.rejects(saveRecords(clinician,{upserts:[{coll:"dispenses",item:{...dispense,quantity:2}}]}),{status:403});
 await assert.rejects(saveRecords(clerk,{upserts:[{coll:"dispenses",item:{...dispense,void:{reason:"Entered in error"}}}]}),{status:403});
 await assert.rejects(saveRecords(clinician,{upserts:[{coll:"dispenses",item:{...dispense,void:{reason:" "}}}]}),{status:400});
});

test("voiding with return to stock posts one reversal and keeps the original record", async()=>{
 const {dispensedByName,...clientCopy}=dispense;
 await saveRecords(clinician,{upserts:[{coll:"dispenses",item:{...clientCopy,void:{reason:"Entered in error",returned:true}}},{coll:"stockMoves",item:{clinic:"c1",id:"rev1",lot:"glot",kind:"Dispense reversal",delta:1,reason:"Voided dispense d1",dispense:"d1"}}]});
 const saved=JSON.parse((await store.get("records","dispenses__d1")).data);
 assert.equal(saved.void.reason,"Entered in error"); assert.equal(saved.void.returned,true); assert.equal(saved.void.by,"Test Provider");
 assert.equal(saved.dispensedByName,"Server added","server fields kept"); assert.equal(saved.quantity,1);
 assert.equal(await balance("glot"),5);
 await assert.rejects(saveRecords(clinician,{upserts:[{coll:"dispenses",item:{...saved,void:{reason:"again"}}}]}),{status:403});
 await assert.rejects(saveRecords(admin,{upserts:[{coll:"stockMoves",item:{clinic:"c1",id:"rev2",lot:"glot",kind:"Dispense reversal",delta:1,reason:"again",dispense:"d1"}}]}),{status:400});
});
