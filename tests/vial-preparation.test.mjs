import {test} from "node:test";
import assert from "node:assert/strict";
// Fictional data only.
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {store}=await import("../lib/store.mjs");
const {saveRecords}=await import("../lib/api.mjs");
const {inventoryApi}=await import("../lib/inventory-audit.mjs");
const admin={kind:"admin",uid:"admin",role:"Administrator",name:"Admin"};
const clinician={kind:"staff",uid:"clin",role:"Clinician",clinic:"c1",recordId:"clinician",name:"Dr Example"};
const clerk={kind:"staff",uid:"clerk",role:"Front desk",clinic:"c1",recordId:"clerkstaff",name:"Test clerk"};
const record=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,clinic:item.clinic||item.id,patient:item.patient||"",data:JSON.stringify(item)}});
const item={clinic:"c1",id:"item",name:"Test tablets",strength:"Test",unit:"Tablet",bulk:true};
const bulk={clinic:"c1",id:"bulk",item:"item",number:"L1",expiry:"2099-01-01",quarantine:false};
const vial={clinic:"c1",id:"vial",item:"item",number:"L1",expiry:"2098-06-01",quarantine:false,prep:{source:"bulk",size:45}};
await store.commit([
 record("clinics",{id:"c1",name:"Test clinic",scheduling:{providers:[{name:"Dr Example",active:true}]}}),
 record("staff",{clinic:"c1",id:"clinician",name:"Dr Example",role:"Clinician"}),
 record("staff",{clinic:"c1",id:"clerkstaff",name:"Test clerk",role:"Front desk"}),
 record("patients",{clinic:"c1",id:"p1",name:"Fictional patient"}),
 record("notes",{clinic:"c1",id:"note",patient:"p1",provider:"Dr Example",status:"Draft"}),
 record("stockItems",item),record("stockLots",bulk),
 record("stockMoves",{clinic:"c1",id:"receipt",lot:"bulk",kind:"Received",delta:3000,reason:"Test invoice",at:"2026-12-20T12:00:00Z"})
]);
const move=(id,lot,delta,prep,over={})=>({coll:"stockMoves",item:{clinic:"c1",id,lot,kind:"Vial preparation",delta,prep,reason:"Test prep",at:"2026-12-20T12:00:00Z",...over}});
const lots=(...x)=>x.map(item=>({coll:"stockLots",item}));
const balance=async lot=>(await store.query("records",[["clinic","c1"],["coll","stockMoves"]])).map(r=>JSON.parse(r.data)).filter(m=>m.lot===lot).reduce((a,m)=>a+m.delta,0);
test("preparation needs permission and a matched, whole-vial pair within the bulk balance",async()=>{
 const ok=[move("o1","bulk",-450,"p1"),move("i1","vial",450,"p1")];
 await assert.rejects(saveRecords(clerk,{upserts:[...lots(vial),...ok]}),{status:403});
 for(const bad of [
  [ok[0]],
  [move("o1","bulk",-450,"p1"),move("i1","vial",405,"p1")],
  [move("o1","bulk",-450,""),move("i1","vial",450,"")],
  [move("o1","bulk",-44,"p1"),move("i1","vial",44,"p1")]])
  await assert.rejects(saveRecords(admin,{upserts:[...lots(vial),...bad]}),{status:400});
 for(const v of [{...vial,expiry:"2099-06-01"},{...vial,number:"OTHER"},{...vial,prep:{source:"other",size:45}},{...vial,prep:{source:"bulk",size:0}}])
  await assert.rejects(saveRecords(admin,{upserts:[...lots(v),...ok]}),{status:400});
 await assert.rejects(saveRecords(admin,{upserts:[...lots(vial),move("o1","bulk",-3015,"p1"),move("i1","vial",3015,"p1")]}),{status:409});
 assert.equal(await balance("bulk"),3000);
 await saveRecords(admin,{upserts:[...lots(vial),...ok]});
 assert.equal(await balance("bulk"),2550);assert.equal(await balance("vial"),450);
});
test("two preparations in one save can't overdraw the bulk lot, and a pair can't be replayed",async()=>{
 await assert.rejects(saveRecords(admin,{upserts:[move("o2","bulk",-1350,"p2"),move("i2","vial",1350,"p2"),move("o3","bulk",-1350,"p3"),move("i3","vial",1350,"p3")]}),{status:409});
 await assert.rejects(saveRecords(admin,{upserts:[move("o4","bulk",-45,"p1"),move("i4","vial",45,"p1")]}),{status:409});
 assert.equal(await balance("bulk"),2550);
});
const supply=(n,lot,quantity,extra=[])=>{const id="d"+n,rxid="rx"+n,l=lot.id==="vial"?vial:bulk;
 const d={clinic:"c1",id,patient:"p1",item:"item",lot:l.id,lotNumber:l.number,expiry:l.expiry,name:item.name,strength:item.strength,quantity,unit:"Tablet",dose:"x",route:"x",frequency:"x",indication:"x",date:"2026-12-20",encounter:"note",provider:"Dr Example",dispensedById:"clerkstaff",dispenseStaffConfirmed:true,signIntent:true,rxOrder:rxid,medication:"m"+n};
 const rx={id:rxid,clinic:"c1",patient:"p1",encounter:"note",fulfillment:"stock",stockItem:"item",stockLot:l.id,stockQty:quantity,stockUnit:"Tablet",stockLotNumber:l.number,stockExpiry:l.expiry,quantity:quantity+" Tablet",refills:0,name:d.name,strength:d.strength,dose:"x",route:"x",frequency:"x",indication:"x",date:d.date,provider:d.provider,status:"Signed • dispensed onsite",dispenseId:id,chartMedication:d.medication,signIntent:true};
 return saveRecords(clinician,{upserts:[{coll:"dispenses",item:d},{coll:"rxOrders",item:rx},{coll:"patients",item:{clinic:"c1",id:"p1",name:"Fictional patient",medications:[{id:d.medication,stockSupplies:[{dispenseId:id,rxOrder:rxid}]}]}},{coll:"stockMoves",item:{clinic:"c1",id:"mv"+n,lot:l.id,kind:"Visit dispense",delta:-quantity,reason:"Test supply",dispense:id,at:"2026-12-20T13:00:00Z"}},...extra]})};
test("only whole prepared vials reach patients",async()=>{
 await assert.rejects(supply(1,bulk,45),{status:400,message:/Prepare vials first/});
 await assert.rejects(supply(2,vial,30),{status:400,message:/whole vials/});
 await supply(3,vial,45);assert.equal(await balance("vial"),405);assert.equal(await balance("bulk"),2550);
});
test("a hold on the bulk lot also stops its vials",async()=>{
 await saveRecords(admin,{upserts:lots({...bulk,quarantine:true})});
 await assert.rejects(supply(4,vial,45),{status:400,message:/on hold/});
 await assert.rejects(saveRecords(admin,{upserts:[move("o5","bulk",-45,"p5"),move("i5","vial",45,"p5")]}),{status:400});
 const now=new Date().toISOString().slice(0,10);
 const r=await inventoryApi(admin,"GET","report",new URLSearchParams({clinic:"c1",from:"2026-01-01",to:now>"2026-12-31"?now:"2026-12-31"}));
 assert.equal(r.inventory.find(x=>x.form==="45-count vials").quarantine,true);assert.ok(r.inventory.some(x=>x.form==="Bulk"));
 await saveRecords(admin,{upserts:lots(bulk)});
});
test("vials can be undone but not beyond what is left; receipts go to the bottle",async()=>{
 await assert.rejects(saveRecords(admin,{upserts:[move("o6","bulk",450,"p6"),move("i6","vial",-450,"p6")]}),{status:409});
 await saveRecords(admin,{upserts:[move("o7","bulk",45,"p7"),move("i7","vial",-45,"p7")]});
 assert.equal(await balance("bulk"),2595);assert.equal(await balance("vial"),360);
 await assert.rejects(saveRecords(admin,{upserts:[move("r1","vial",45,"",{kind:"Received"})]}),{status:400});
});
test("marking bulk needs inventory access and tablets or capsules",async()=>{
 await assert.rejects(saveRecords(clerk,{upserts:[{coll:"stockItems",item:{...item,bulk:false}}]}),{status:403});
 await assert.rejects(saveRecords(admin,{upserts:[{coll:"stockItems",item:{...item,id:"i2",unit:"Vial"}}]}),{status:400});
});
