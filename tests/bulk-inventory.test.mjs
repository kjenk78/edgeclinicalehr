import {test} from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";process.env.EDGE_BULK_PILOT="1";
const {store}=await import("../lib/store.mjs");
const {bulkApi,referenceSchedule,lookupNdc}=await import("../lib/bulk-inventory.mjs");
const admin={kind:"admin",uid:"admin",role:"Administrator"};
const sub={kind:"staff",uid:"sub",role:"Subadministrator",clinic:"c1"};
const query=c=>new URLSearchParams({clinic:c});
const get=(me=admin,c="c1")=>bulkApi(me,"GET","status",query(c));
const post=(action,body,me=admin)=>bulkApi(me,"POST",action,new URLSearchParams(),{clinic:"c1",request:crypto.randomUUID(),confirmed:true,...body});
for(const c of ["c1","c2","c3"])await store.commit([{coll:"records",id:"clinics__"+c,fields:{data:JSON.stringify({id:c,access:{status:c==="c3"?"Suspended":"Active"}})}}]);
const received=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Chicago",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const future="2099-01-01";
const shipment={name:"Phentermine",strength:"Fictional tablet",supplier:"Test supplier",invoice:"TEST-01",manufacturer:"Test manufacturer",lotNumber:"TEST-LOT",ndc:"00000-0000-00",schedule:"IV",received,expiry:future,containers:1,unitsPerContainer:3000,physicalCount:3000};
let lot;
test("reference matches phentermine correctly; unknown remains unknown; role and disable controls",async()=>{
 assert.equal(referenceSchedule("Phentermine hydrochloride"),"IV");assert.equal(referenceSchedule("Adipex-P"),"IV");assert.equal(referenceSchedule("Adderall XR"),"II");assert.equal(referenceSchedule("Unmatched product"),null);
 await assert.rejects(get(sub,"c2"),{status:403});await assert.rejects(get(admin,"c3"),{status:403});await assert.rejects(get({kind:"patient",uid:"pat"}),{status:403});
 process.env.EDGE_BULK_PILOT="0";assert.equal((await get()).enabled,false);await assert.rejects(post("receive",shipment),{status:403});process.env.EDGE_BULK_PILOT="1";
});
test("receipt requires exact count and Schedule IV; packaging conserves inventory and provenance",async()=>{
 await assert.rejects(post("receive",{...shipment,schedule:"Noncontrolled"}),{status:400});
 await assert.rejects(post("receive",{...shipment,physicalCount:2999}),{status:400});
 const r=await post("receive",shipment,sub);lot=r.event.lot;
 await assert.rejects(post("receive",shipment),{status:409});
 const batch={lot,lines:[{vials:10,units:45},{vials:12,units:30}],physicalCount:810,expiry:future};
 assert.ok((await post("pack",batch)).ok);
 const l=(await get()).lots[0];assert.equal(l.loose,2190);assert.equal(l.prepared,810);assert.equal(l.onHand,3000);assert.equal(l.packages.length,22);
 assert.ok(l.packages.every(p=>p.lot===lot));assert.equal(new Set(l.packages.map(p=>p.id)).size,22);
 await assert.rejects(post("pack",{...batch,lines:[{vials:200,units:45}],physicalCount:9000}),{status:409});
 await assert.rejects(post("pack",{...batch,expiry:"2099-01-02"}),{status:400});
});
test("simulated supply subtracts one vial, no double dispense, discrepancy does not alter count, isolated clinic",async()=>{
 const p=(await get()).lots[0].packages[0];
 await post("test-dispense",{lot,packages:[p.id],prescriber:"TEST-PRESCRIBER-A",dispenser:"TEST-STAFF-A"});
 let l=(await get()).lots[0];assert.equal(l.onHand,2955);assert.equal(l.loose,2190);assert.equal(l.prepared,765);
 await assert.rejects(post("test-dispense",{lot,packages:[p.id],prescriber:"TEST-PRESCRIBER-A",dispenser:"TEST-STAFF-A"}),{status:409});
 const c=await post("count",{lot,period:"Closing",loose:2189,prepared:765});assert.equal(c.event.varianceLoose,-1);
 l=(await get()).lots[0];assert.equal(l.loose,2190);assert.equal((await get(admin,"c2")).lots.length,0);
 assert.equal((await bulkApi(admin,"GET","export",query("c1"))).warning,"FICTIONAL WORKFLOW TEST — NOT AN OFFICIAL INVENTORY");
});
test("simultaneous conflicting writes cannot overdraw ledger",async()=>{
 const b={lot,lines:[{vials:1,units:1500}],physicalCount:1500,expiry:future};
 const results=await Promise.allSettled([post("pack",b),post("pack",b)]);assert.equal(results.filter(x=>x.status==="fulfilled").length,1);assert.equal((await get()).lots[0].loose,690);
});
test("FDA exact package lookup never interprets absent schedule as noncontrolled",async()=>{
 const fake=async url=>{assert.equal(url.hostname,"api.fda.gov");assert.equal(url.searchParams.get("search"),'packaging.package_ndc:"00000-0000-00"');return {ok:true,status:200,json:async()=>({results:[{generic_name:"Test product",packaging:[{package_ndc:"00000-0000-00"}]}]})}};
 assert.equal((await lookupNdc("00000-0000-00",fake)).matches[0].schedule,"Unknown");
 await assert.rejects(lookupNdc("invalid",fake),{status:400});
});
test("bulk pilot adjustments require admin, comments and exact prior balance",async()=>{
 const current=(await get()).lots[0];const b={lot,before:current.loose,after:current.loose-1,removedPackages:[],reason:"Fictional reconciled breakage"};
 await assert.rejects(post("adjust",{...b,reason:""}),{status:400});
 await assert.rejects(post("adjust",b,{kind:"staff",role:"Clinician",clinic:"c1",uid:"x"}),{status:403});
 await post("adjust",b,sub);assert.equal((await get()).lots[0].loose,current.loose-1);
 await assert.rejects(post("adjust",b,sub),{status:409});
});
