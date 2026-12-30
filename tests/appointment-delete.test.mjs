import test from "node:test";import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {store}=await import("../lib/store.mjs"),{saveRecords}=await import("../lib/api.mjs"),{deleteAppointmentApi:del}=await import("../lib/appointment-delete.mjs");
const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic:x.clinic||"c1",patient:x.patient||"",data:JSON.stringify({clinic:"c1",...x})}});
const appt=(id,x={})=>rec("appointments",{id,patient:"p1",date:"2027-01-05",time:"09:00",type:"Follow-up",provider:"Ada",status:"Scheduled",...x});
const staff=(id,role,access={})=>rec("staff",{id,name:id,role,access:{status:"Active",grants:[],...access}}),me=(id,role)=>({uid:"u-"+id,kind:"staff",clinic:"c1",role,recordId:id}),admin={uid:"o",kind:"admin",email:"o@example.invalid"};
const desk=me("desk","Front desk"),bill=me("bill","Billing"),has=id=>store.get("records","appointments__"+id),no=(status,p)=>assert.rejects(p,e=>e.status===status);
await store.commit([rec("clinics",{id:"c1",clinic:"c1"}),staff("desk","Front desk"),staff("bill","Billing"),staff("bill2","Billing",{grants:["schedule"]}),staff("view","Billing",{viewGrants:["schedule"]}),
 ...["a1","a2","a3","a4","a5","a6","a7"].map(x=>appt(x)),appt("done",{status:"Completed"}),appt("out",{status:"In room",checkout:{charge:"ch"}}),appt("other",{clinic:"c2"}),
 rec("notes",{id:"draft",patient:"p1",status:"Draft",appointment:"a2",s:"Kept text"}),rec("notes",{id:"signed",patient:"p1",status:"Signed",appointment:"a3",providerSignature:{name:"Ada"}}),
 rec("patientCharges",{id:"ch4",patient:"p1",appointment:"a4",amount:100}),rec("patientCharges",{id:"ch5",patient:"p1",appointment:"a5",amount:100,void:{at:"x"}}),rec("reminders",{id:"r1",appointment:"a1"}),rec("reminders",{id:"r2",appointment:"a7"}),
 {coll:"telehealthVisitLinks",id:"t1",fields:{clinic:"c1",patient:"p1",appointment:"a1"}}]);
test("scheduling staff delete an open visit, with its reminders and links, and the log says who",async()=>{
 assert.deepEqual(await del(desk,{id:"a1"}),{deleted:"a1",notes:[]});assert.equal(await has("a1"),null);
 assert.equal(await store.get("records","reminders__r1"),null);assert.ok(await store.get("records","reminders__r2"));assert.equal(await store.get("telehealthVisitLinks","t1"),null);
 const log=(await store.query("records",[["coll","audit"]])).map(r=>JSON.parse(r.data));assert.equal(log.length,1);assert.equal(log[0].role,"Front desk");assert.match(log[0].msg,/a1 · 2027-01-05 · 09:00/);
 await no(404,del(desk,{id:"a1"}));
});
test("only scheduling staff of that clinic, never patients",async()=>{
 await no(403,del(bill,{id:"a6"}));await no(403,del(me("view","Billing"),{id:"a6"}));await no(404,del(desk,{id:"other"}));await no(403,del({uid:"p",kind:"patient",clinic:"c1",recordId:"p1"},{id:"a6"}));await no(400,del(desk,{id:"../x"}));
 assert.ok(await has("a6"));await del(me("bill2","Billing"),{id:"a6"});assert.equal(await has("a6"),null);
});
test("a draft note stays and is unlinked; front desk never receives its text",async()=>{
 const r=await del(desk,{id:"a2"});assert.equal(r.notes.length,1);assert.equal(r.notes[0].s,undefined);
 const n=JSON.parse((await store.get("records","notes__draft")).data);assert.equal(n.s,"Kept text");assert.equal(n.appointment,"");assert.ok(n.visitLink.at);
});
test("completed, checked out, signed or charged visits are for the organization administrator, with a reason",async()=>{
 for(const id of ["done","out","a3","a4"]){await no(403,del(desk,{id,reason:"Booked by mistake"}));await no(403,del({...desk,role:"Subadministrator"},{id,reason:"Booked by mistake"}));await no(400,del(admin,{id}));assert.ok(await has(id));await del(admin,{id,reason:"Booked by mistake"});assert.equal(await has(id),null)}
 assert.ok(await store.get("records","patientCharges__ch4"));const n=JSON.parse((await store.get("records","notes__signed")).data);assert.equal(n.status,"Signed");assert.ok(n.providerSignature);
 await del(desk,{id:"a5"});assert.equal(await has("a5"),null); // its only charge was voided
});
test("an old screen can neither delete around the rules nor bring a deleted visit back",async()=>{
 await no(403,saveRecords(desk,{upserts:[],deletes:[{coll:"appointments",id:"a7"}]}));
 await saveRecords(desk,{upserts:[{coll:"appointments",item:{id:"a1",clinic:"c1",patient:"p1",date:"2027-01-05",time:"09:00",status:"Checked in"}}],deletes:[]});assert.equal(await has("a1"),null);
});
