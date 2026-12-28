import {test} from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {signPinApi}=await import("../lib/sign-pin.mjs");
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
 const d={clinic:"c1",id:"d1",patient:"p1",item:"item",lot:"lot",lotNumber:"L1",expiry:"2099-01-01",name:"Test tablets",strength:"Test",quantity:5,unit:"Tablet",dose:"test dose",route:"test route",frequency:"test instructions",indication:"test indication",date:"2026-12-20",encounter:"note",provider:"Dr Example",dispensedById:"clerkstaff",dispenseStaffConfirmed:true,signIntent:true,rxOrder:"rx1",medication:"med1"};
 const rx={id:"rx1",clinic:"c1",patient:"p1",encounter:"note",fulfillment:"stock",stockItem:"item",stockLot:"lot",stockQty:5,stockUnit:"Tablet",stockLotNumber:"L1",stockExpiry:"2099-01-01",quantity:"5 Tablet",refills:0,name:d.name,strength:d.strength,dose:d.dose,route:d.route,frequency:d.frequency,indication:d.indication,date:d.date,provider:d.provider,status:"Signed • dispensed onsite",dispenseId:d.id,chartMedication:d.medication,signIntent:true};
 const pt={clinic:"c1",id:"p1",name:"Fictional patient",medications:[{id:"med1",stockSupplies:[{dispenseId:d.id,rxOrder:rx.id}]}]};
 const m={clinic:"c1",id:"m1",lot:"lot",kind:"Visit dispense",delta:-5,reason:"Test supply",dispense:"d1",at:"2026-12-20T13:00:00Z"};
 const saveSupply=(me,overD={},overR={},overP=pt,overM=m)=>saveRecords(me,{upserts:[{coll:"dispenses",item:{...d,...overD}},{coll:"rxOrders",item:{...rx,...overR}},{coll:"patients",item:overP},{coll:"stockMoves",item:overM}]});
 await assert.rejects(save(clinician,"dispenses",d),{status:400});
 await assert.rejects(saveSupply(clinician,{provider:"Forged prescriber"}),{status:403});
 await assert.rejects(saveSupply(clinician,{dispensedById:"unavailable"}),{status:400});
 await assert.rejects(saveSupply(clinician,{dispenseStaffConfirmed:false}),{status:400});
 await assert.rejects(saveSupply(clinician,{signIntent:false}),{status:400});
 await assert.rejects(saveSupply(clinician,{}, {stockQty:6}),{status:400});
 await assert.rejects(saveSupply(clinician,{}, {},{...pt,medications:[]}),{status:400});
 await assert.rejects(saveSupply(clinician,{}, {},pt,{...m,delta:-6}),{status:400});
 await assert.rejects(saveSupply(clerk),{status:403});
 await assert.rejects(saveSupply(admin),{status:403});
 // Linked to their own record, the administrator still needs that clinician's PIN for this order, and only that clinician.
 const boss={...admin,uid:"boss",email:"boss@example.invalid"},own=JSON.parse((await store.get("records","staff__clinician")).data),put=x=>store.commit([{coll:"records",id:"staff__clinician",fields:{coll:"staff",rid:"clinician",clinic:"c1",patient:"",data:JSON.stringify(x)}}]);
 await assert.rejects(saveSupply(boss),{status:403});
 await put({...own,adminLink:"boss@example.invalid"});
 await assert.rejects(saveSupply(boss),/signing PIN/);
 await signPinApi(boss,"POST","set",{clinic:"c1",pin:"4827"});
 await assert.rejects(signPinApi(boss,"POST","verify",{clinic:"c1",note:"rx1",pin:"1357",order:true}),{status:403});
 await signPinApi(boss,"POST","verify",{clinic:"c1",note:"another-order",pin:"4827",order:true});
 await assert.rejects(saveSupply(boss),/signing PIN/,"a PIN check covers one order");
 await signPinApi(boss,"POST","verify",{clinic:"c1",note:"rx1",pin:"4827",order:true});
 await assert.rejects(saveSupply(boss,{provider:"Someone Else"},{provider:"Someone Else"}),{status:403});
 await put({...own,adminLink:"boss@example.invalid",access:{status:"Suspended"}});await assert.rejects(saveSupply(boss),{status:403});
 await put(own);await assert.rejects(saveSupply(boss),{status:403},"unticking the box ends it at once");
 const saved=await saveSupply(clinician,{}, {signedBy:"Spoofed",signedAt:"1900-01-01"});
 const r=JSON.parse((await store.get("records","dispenses__d1")).data);assert.equal(r.prescriberStaffId,"clinician");assert.equal(r.dispensedByName,"Test clerk");assert.equal(r.recordedByUid,"clin");
 const order=JSON.parse((await store.get("records","rxOrders__rx1")).data);assert.equal(order.signedBy,"Dr Example");assert.equal(order.stockAttestation.uid,"clin");assert.equal(order.stockAttestation.staffId,"clinician");assert.notEqual(order.signedAt,"1900-01-01");assert.equal(order.dispenseId,r.id);assert.equal(saved.inventoryRecords.length,2);
 await assert.rejects(save(clinician,"rxOrders",{...order,dose:"Changed"}),{status:403});
 await assert.rejects(saveRecords(admin,{deletes:[{coll:"rxOrders",id:"rx1"}]}),{status:403});
 await assert.rejects(save(admin,"dispenses",{...d,quantity:2}),{status:403});
 await assert.rejects(save(clinician,"stockMoves",{...m,id:"duplicate-move"}),{status:409});
});
test("label request by authenticated staff separate from handoff and reports scope enforced",async()=>{
 await inventoryApi(clerk,"POST","label",new URLSearchParams(),{clinic:"c1",dispense:"d1",copies:1,size:"4x2"});
 const qs=new URLSearchParams({clinic:"c1",from:"2026-01-01",to:"2099-01-01"});
 const r=await inventoryApi(sub,"GET","report",qs);assert.equal(r.inventory[0].quantity,85);assert.equal(r.dispenses[0].prescriber,"Dr Example");assert.equal(r.labels[0].actorName,"Test clerk");assert.equal(r.labels[0].action,"Label print requested");
 await assert.rejects(inventoryApi(clerk,"GET","report",qs),{status:403});
 await assert.rejects(inventoryApi(patient,"GET","report",qs),{status:403});
 await assert.rejects(inventoryApi(sub,"GET","report",new URLSearchParams({clinic:"c2",from:"2026-01-01",to:"2099-01-01"})),{status:403});
});

test("catalog separates exact package NDC and compounded manual products",async()=>{
 const i={clinic:"c1",id:"itemNdc",name:"Fictional NDC product",strength:"Test",unit:"Tablet",ndc:"01234-5678-9",compounded:false};
 // Compounded products may carry an NDC (e.g. 503B outsourcing facilities) but don't need one.
 await save(sub,"stockItems",{...i,id:"compoundNdc",compounded:true});
 await assert.rejects(save(sub,"stockItems",{...i,id:"compoundBad",ndc:"12345",compounded:true}),{status:400});
 await assert.rejects(save(sub,"stockItems",{...i,ndc:"01234567890"}),{status:400});
 await save(sub,"stockItems",i);
 await assert.rejects(save(sub,"stockItems",{...i,ndc:"01234-5678-8"}),{status:403});
 await save(sub,"stockItems",{...i,id:"compound",name:"Fictional compounded item",ndc:"",compounded:true});
});
test("staff override dispense before prescriber signature: reason, visit decision and pending attestation",async()=>{
 await store.commit([record("stockLots",{clinic:"c1",id:"olot",item:"item",number:"O1",expiry:"2099-01-01"}),record("stockMoves",{clinic:"c1",id:"oreceipt",lot:"olot",kind:"Received",delta:20,reason:"Test invoice",at:"2026-12-20T12:00:00Z"}),record("staff",{clinic:"c1",id:"aide",name:"Test aide",role:"Medical assistant"})]);
 const d={clinic:"c1",id:"od1",patient:"p1",encounter:"note",item:"item",lot:"olot",lotNumber:"O1",expiry:"2099-01-01",name:"Test tablets",strength:"Test",quantity:4,unit:"Tablet",dose:"test dose",route:"test route",frequency:"test instructions",indication:"test indication",provider:"Dr Example",date:"2026-12-20",override:true,overrideReason:"Patient waiting; prescriber in next visit",dispensedById:"clerkstaff",dispenseStaffConfirmed:true};
 const m={clinic:"c1",id:"om1",lot:"olot",kind:"Visit dispense",delta:-4,reason:"Override supply",dispense:"od1",at:"2026-12-20T13:00:00Z"};
 const post=(me,od={},om=m)=>saveRecords(me,{upserts:[{coll:"dispenses",item:{...d,...od}},{coll:"stockMoves",item:om}]});
 await assert.rejects(post(clerk,{overrideReason:""}),{status:400});
 await assert.rejects(post(clerk,{provider:"Unknown prescriber"}),{status:400});
 await assert.rejects(post(clerk,{encounter:"missing"}),{status:400});
 await assert.rejects(post(clerk,{},{...m,delta:-3}),{status:400});
 await assert.rejects(post(clerk,{quantity:40},{...m,delta:-40}),{status:409});
 await assert.rejects(post(clerk,{override:false}),{status:403});
 await post(clerk);
 const r=JSON.parse((await store.get("records","dispenses__od1")).data);
 assert.equal(r.attestation.status,"Pending prescriber attestation");assert.equal(r.attestation.overrideByUid,"clerk");assert.equal(r.dispensedByName,"Test clerk");
 await assert.rejects(post(clerk,{overrideReason:"Edited later"}),{status:403});
});
test("only the organization administrator deletes or restores catalog items, and history is kept",async()=>{
 const at="2026-12-20T12:00:00Z",has=async id=>{const r=await store.get("records","stockItems__"+id);return r&&JSON.parse(r.data)},api=(me,action,body)=>inventoryApi(me,"POST",action,null,{clinic:"c1",...body}),del=(me,item,o={})=>api(me,"delete-item",{item,reason:"Added by mistake",confirmed:true,...o});
 await store.commit([record("stockItems",{clinic:"c1",id:"never",name:"Never received",strength:"1 mg",unit:"Tablet",ndc:"0000-0000-01"}),record("stockItems",{clinic:"c1",id:"used",name:"Used up",strength:"2 mg",unit:"Tablet"}),record("stockLots",{clinic:"c1",id:"ul",item:"used",number:"U1",expiry:"2099-01-01"}),record("stockMoves",{clinic:"c1",id:"u1",lot:"ul",kind:"Received",delta:5,reason:"x",at}),record("stockItems",{clinic:"c2",id:"other",name:"Other clinic",strength:"1",unit:"Tablet"})]);
 for(const me of [sub,clinician,clerk,patient])await assert.rejects(del(me,"never"),{status:403});
 await assert.rejects(del(admin,"never",{reason:" "}),{status:400});await assert.rejects(del(admin,"never",{confirmed:false}),{status:400});await assert.rejects(del(admin,"other"),{status:404});
 assert.equal((await del(admin,"never")).erased,true);assert.equal(await has("never"),null);
 await assert.rejects(del(admin,"used"),{status:409});
 await save(admin,"stockMoves",{clinic:"c1",id:"u2",lot:"ul",kind:"Count adjustment",delta:-5,before:5,after:0,reason:"Destroyed",at});
 const r=await del(admin,"used");assert.equal(r.item.removed.reason,"Added by mistake");assert.match(r.audit.msg,/history kept: Used up 2 mg/);
 // An ordinary save can't bring it back or receive into it; past records still name it.
 const plain={...(await has("used"))};delete plain.removed;await save(sub,"stockItems",plain);assert.ok((await has("used")).removed);
 await assert.rejects(save(sub,"stockMoves",{clinic:"c1",id:"u3",lot:"ul",kind:"Received",delta:5,reason:"x",at}),{status:409});
 const rep=await inventoryApi(admin,"GET","report",new URLSearchParams({clinic:"c1",from:"2026-12-01",to:"2026-12-31"}));assert.ok(rep.movements.some(m=>m.name==="Used up"));
 await assert.rejects(api(sub,"restore-item",{item:"used"}),{status:403});assert.equal((await api(admin,"restore-item",{item:"used"})).item.removed,undefined);await assert.rejects(api(admin,"restore-item",{item:"used"}),{status:409});
 // Nobody can mark an item deleted with an ordinary save.
 await save(sub,"stockItems",{...(await has("used")),removed:{by:"x"}});assert.equal((await has("used")).removed,undefined);
});
