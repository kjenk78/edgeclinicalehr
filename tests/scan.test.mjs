import {test} from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFileSync} from 'node:fs';
process.env.EDGE_STORE='memory';
process.env.EDGE_AUTH='mock';
const {store}=await import('../lib/store.mjs');
const {scanApi,DOCUMENT_TYPES}=await import('../lib/scan.mjs');
const admin={kind:"admin",uid:"test-admin",role:"Administrator"};
const front={kind:"staff",uid:"test-front",role:"Front desk",clinic:"c1"};
const nurse={kind:"staff",uid:"test-nurse",role:"Nurse",clinic:"c1"};
const patient={kind:"patient",uid:"test-patient",clinic:"c1",recordId:"p1"};
const billing={kind:"staff",uid:"test-billing",role:"Billing",clinic:"c1"};
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO9ZxFAAAAAASUVORK5CYII=';
const query=(c="c1",p="p1",id="")=>new URLSearchParams({clinic:c,patient:p,id});
const upload=(ov={})=>({id:crypto.randomUUID(),clinic:"c1",patient:"p1",category:"Identification",confirmed:true,type:"image/png",data:png,source:"Workstation scanner",...ov});
const run=(me,body)=>scanApi(me,"POST","save",new URLSearchParams(),body);
const list=(me,c,p)=>scanApi(me,"GET","list",query(c,p),null);
const seed=async(c,p,status="Active")=>store.commit([
  {coll:"records",id:"clinics__"+c,fields:{data:JSON.stringify({id:c,access:{status}})}},
  {coll:"records",id:"patients__"+p,fields:{clinic:c,data:JSON.stringify({id:p,clinic:c})}}
]);
await seed("c1","p1");await seed("c2","p2");await seed("c3","p3","Suspended");
test("server document labels match exact existing document menu",()=>{
  const src=readFileSync(new URL('../dist/workspace.html',import.meta.url),'utf8');
  assert.deepEqual(JSON.parse(src.match(/const documentTypes=(\[[^;]+\]);/)[1]),DOCUMENT_TYPES);
});
test("front desk scans ID; nurse retrieves, category preserved, no bytes in index",async()=>{
  const b=upload(),r=await run(front,b);assert.equal(r.doc.category,"Identification");
  const rows=await list(nurse);assert.equal(rows.docs.length,1);assert.equal(rows.docs[0].id,b.id);assert.equal(rows.docs[0].data,undefined);
  assert.equal((await scanApi(nurse,"GET","file",query("c1","p1",b.id))).data,png);
  assert.equal((await store.get("records","patients__p1")).data,JSON.stringify({id:"p1",clinic:"c1"}));
  assert.ok(await store.get("records","audit__scan-"+b.id));
  assert.equal((await run(front,b)).alreadySaved,true);
  await assert.rejects(run(front,{...b,category:"Insurance Card"}),{status:409});
});
test("all nine menu categories accepted, no blank or fabricated label",async()=>{
 for(const category of DOCUMENT_TYPES)assert.equal((await run(front,upload({category}))).doc.category,category);
 for(const category of ["","other","Identification<script>"])await assert.rejects(run(front,upload({category})),{status:400});
});
test("cross-clinic, wrong patient, billing, patient portal, suspended clinic denied",async()=>{
 await assert.rejects(run(front,upload({clinic:"c2",patient:"p2"})),{status:403});
 await assert.rejects(run(front,upload({patient:"p2"})),{status:404});
 await assert.rejects(run(patient,upload()),{status:403});
 await assert.rejects(list(patient),{status:403});
 await assert.rejects(run(billing,upload()),{status:403});
 await assert.rejects(run(admin,upload({clinic:"c3",patient:"p3"})),{status:403});
 const r=await run(admin,upload({clinic:"c2",patient:"p2"}));await assert.rejects(scanApi(front,"GET","file",query("c1","p1",r.doc.id)),{status:404});
});
test("confirmation, content and size checks",async()=>{
 for(const changes of [{confirmed:false},{type:"text/html"},{data:"PHI"},{type:"application/pdf"},{data:"A".repeat(900000)},{source:"unknown"}])await assert.rejects(run(front,upload(changes)),{status:400});
});
test("concurrent retries are idempotent",async()=>{
 const b=upload(),r=await Promise.all([run(front,b),run(front,b)]);assert.equal(r[0].doc.id,r[1].doc.id);assert.equal((await list(front)).docs.filter(d=>d.id===b.id).length,1);
});
test("administrators and own-clinic subadministrators delete scans with a reason; file gone, tombstone kept, not restorable",async()=>{
  const sub={kind:"staff",uid:"test-sub",role:"Subadministrator",clinic:"c1"},sub2={kind:"staff",uid:"test-sub2",role:"Subadministrator",clinic:"c2"};
  const b=upload({category:"Insurance Card"});await run(front,b);
  const del=(me,body)=>scanApi(me,"POST","delete",new URLSearchParams(),{clinic:"c1",patient:"p1",...body});
  await assert.rejects(del(nurse,{id:b.id,reason:"wrong patient"}),{status:403});
  await assert.rejects(del(sub2,{id:b.id,reason:"wrong patient"}),{status:403});
  await assert.rejects(del(sub,{id:b.id,reason:""}),{status:400});
  const r=await del(sub,{id:b.id,reason:"Filed to wrong patient"});assert.equal(r.deleted,true);
  assert.ok(!(await list(nurse)).docs.some(d=>d.id===b.id));
  await assert.rejects(scanApi(nurse,"GET","file",query("c1","p1",b.id),null),{status:404});
  assert.equal(await store.get("scanFiles",b.id),null);
  const tomb=await store.get("scanIndex",b.id);assert.equal(tomb.deleteReason,"Filed to wrong patient");
  const again=await scanApi(admin,"POST","restore",new URLSearchParams(),{doc:{id:b.id,clinic:"c1",patient:"p1",category:"Insurance Card",type:"image/png",data:png}});assert.equal(again.skipped,true);
  const b2=upload();await run(front,b2);assert.equal((await del(admin,{id:b2.id,reason:"Duplicate"})).deleted,true);
});

test("clinic-specific scanner options are managed by own-clinic subadmins and org admin only",async()=>{
 const sub={kind:"staff",uid:"test-sub",role:"Subadministrator",clinic:"c1"};
 const get=(me,c)=>scanApi(me,"GET","settings",new URLSearchParams({clinic:c}));
 const put=(me,c,methods,ambirPilotConfirmed=false)=>scanApi(me,"POST","settings",new URLSearchParams(),{clinic:c,methods,ambirPilotConfirmed});
 assert.deepEqual(await get(front,"c1"),{methods:["camera","windows"],canManage:false});
 await assert.rejects(put(front,"c1",["ambir"],true),{status:403});
 await assert.rejects(put(sub,"c2",["camera"]),{status:403});
 await assert.rejects(get(sub,"c2"),{status:403});
 await assert.rejects(get(patient,"c1"),{status:403});
 await assert.rejects(put(admin,"c3",["camera"]),{status:403});
 await assert.rejects(put(sub,"c1",["ambir"]),{status:400});
 await assert.rejects(put(sub,"c1",["camera","camera"]),{status:400});
 await assert.rejects(put(sub,"c1",["bogus"]),{status:400});
 await assert.rejects(run(front,upload({source:"Ambir scanner"})),{status:403});
 assert.deepEqual(await put(sub,"c1",["ambir"],true),{methods:["ambir"],canManage:true});
 assert.deepEqual(await get(nurse,"c1"),{methods:["ambir"],canManage:false});
 assert.deepEqual((await get(admin,"c2")).methods,["camera","windows"]);
 await assert.rejects(run(front,upload({source:"Workstation scanner"})),{status:403});
 await assert.rejects(run(front,upload({source:"Camera capture"})),{status:403});
 const doc=(await run(front,upload({source:"Ambir scanner"}))).doc;
 assert.equal(doc.source,"Ambir scanner");
 assert.equal((await run(front,upload({source:"Scan to folder"}))).doc.source,"Scan to folder");
 assert.ok((await store.query("records",[["coll","audit"]])).some(r=>JSON.parse(r.data).msg==="Clinic scan methods updated · ambir"));
 assert.deepEqual((await put(admin,"c1",[])).methods,[]);
 await assert.rejects(run(front,upload({source:"Ambir scanner"})),{status:403});
 assert.equal((await run(front,upload({source:"File capture"}))).doc.source,"File capture");
 await put(admin,"c1",["camera","windows"]);
});
