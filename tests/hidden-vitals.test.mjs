// Vitals from masked or deleted notes leave the chart, come back when the note does, and are never erased. Fictional data only.
import {test} from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {store}=await import("../lib/store.mjs"),{loadDb,saveRecords}=await import("../lib/api.mjs"),{visibleVitals,noteVitalLinks}=await import("../lib/hidden-vitals.mjs");
const v=(id,encounter="",weight=180)=>({id,encounter,date:"2026-12-01",time:"09:00",values:{weight}}),p={id:"p1",vitalsLog:[v("own","n1"),v("roomed"),v("other","n2"),v("free")]};
const n=(id,snap,masked)=>({id,patient:"p1",vitalSnapshot:snap?{id:snap}:null,...(masked?{masked:{reason:"x"}}:{})}),ids=(notes,archive=[])=>visibleVitals(p,notes,archive).map(x=>x.id);
test("readings recorded in or attached to a hidden note go; others stay",()=>{
 assert.deepEqual(ids([n("n1","roomed"),n("n2")]),["own","roomed","other","free"]);
 assert.deepEqual(ids([n("n1","roomed",true),n("n2")]),["other","free"]);
 assert.deepEqual(ids([n("n2")],[{note:n("n1","roomed")}]),["other","free"],"deleted");
 assert.deepEqual(ids([n("n1","roomed",true),n("n2","roomed")]),["roomed","other","free"],"another note still uses it");
 assert.deepEqual(ids([n("n1","other",true),n("n2")]),["roomed","other","free"],"recorded in a note that is still active");
 assert.deepEqual(visibleVitals(p,[{...n("n1","roomed",true),patient:"someone-else"}],[]).length,4);
 assert.deepEqual(noteVitalLinks([n("n2","other"),{id:"z",patient:"p9",vitalSnapshot:{id:"q"}}],[{note:n("n1","roomed")}]),{n1:{p:"p1",v:"roomed",h:1},n2:{p:"p1",v:"other",h:0}});
});
test("staff get ids to hide by, the portal never receives the values, and stored entries survive a save",async()=>{
 const rec=(coll,x,patient)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic:"c1",patient,data:JSON.stringify({clinic:"c1",...x})}}),stored=async()=>JSON.parse((await store.get("records","patients__p1")).data);
 await store.commit([rec("clinics",{id:"c1",name:"Clinic",portalVisibility:{defaults:{vitals:true}}},""),rec("staff",{id:"s1",name:"Nurse A",role:"Nurse"},""),rec("patients",{...p,name:"Robin Example",dob:"1980-05-05",portalAccess:{status:"Enabled"},portalVisibility:{vitals:true}},"p1"),rec("notes",{...n("n1","roomed",true),status:"Signed"},"p1"),rec("noteArchive",{id:"del-n2",patient:"p1",note:n("n2")},"p1")]);
 const nurse={kind:"staff",role:"Nurse",uid:"s",clinic:"c1",recordId:"s1"},db=await loadDb(nurse);assert.deepEqual(db.noteVitals,{n1:{p:"p1",v:"roomed",h:1},n2:{p:"p1",v:"",h:1}});assert.equal(db.notes.length,0);assert.equal(db.patients[0].vitalsLog.length,4);
 const portal=await loadDb({kind:"patient",role:"Patient",uid:"u",clinic:"c1",recordId:"p1"});assert.deepEqual((portal.patients[0].vitalsLog||[]).map(x=>x.id),["free"]);
 await saveRecords(nurse,{upserts:[{coll:"patients",item:{...db.patients[0],phone:"6155550100"}}],deletes:[]});assert.equal((await stored()).vitalsLog.length,4,"nothing is erased");
});
