// The booking link's "new or existing?" rules, enforced on the server. Fictional data only.
import {test} from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {store}=await import("../lib/store.mjs"),{publicRegister,publicBook,publicBookInfo,startPolicy}=await import("../lib/api.mjs"),BC=createRequire(import.meta.url)("../dist/booking-core.js");
const every=[0,1,2,3,4,5,6],rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic:coll==="clinics"?x.id:x.clinic,patient:coll==="patients"?x.id:x.patient||"",data:JSON.stringify(x)}});
const all=async coll=>(await store.query("records",[["coll",coll]])).map(r=>JSON.parse(r.data));
let n=0;const ip=()=>"10.1.0."+(++n);
async function site(id,booking){await store.commit([rec("clinics",{id,name:"Clinic "+id,phone:"6155550199",booking:{slug:"clinic-"+id+"-abcd",enabled:true,...booking},scheduling:{online:true,timezone:"America/Chicago",horizon:30,lead:0,step:30,hours:every.map(d=>({day:d,open:true,periods:[{start:"08:00",end:"17:00"}]})),providers:[{name:"Dr Example",active:true,days:every}],types:[{id:"t1",name:"Visit",duration:30,active:true,online:true,modes:["In person"]}]}}),rec("patients",{id:"known-"+id,clinic:id,name:"Robin Example",dob:"1980-05-05",phone:"",email:"",medications:[]})]);
 const slug="clinic-"+id+"-abcd",info=await publicBookInfo({slug},ip()),day=BC.dateShift(BC.clinicNow("America/Chicago").date,2),times=BC.slots(info.scheduling,[],day,"t1","",undefined,"In person").map(x=>x.time);let i=0;
 const mine=async()=>(await all("patients")).filter(p=>p.clinic===id).length;
 return {slug,info,mine,book:(x,from=ip())=>publicBook({slug,typeId:"t1",mode:"In person",date:day,time:times[i++],name:"Casey Newperson",dob:"1990-02-03",phone:"6155550100",...x},from),register:x=>publicRegister({slug,first:"Casey",last:"Newperson",dob:"1990-02-03",sexAtBirth:"Female",phone:"(615) 555-0100",email:"casey@example.invalid",addr1:"1 Test Street",city:"Nashville",state:"TN",zip:"37201",attest:true,...x},ip())}}
const robin={who:"existing",name:"robin  EXAMPLE",dob:"1980-05-05"};
test("clinics that haven't chosen keep what their links did, and bad values are ignored",()=>{
 const p=b=>{const {newPatients,existingPatients}=startPolicy({booking:b});return [newPatients,existingPatients]};
 assert.deepEqual(p({register:true}),["register","book"]);assert.deepEqual(p({}),["book","book"]);assert.deepEqual(p(undefined),["book","book"]);assert.deepEqual(p({newPatients:"anything",existingPatients:"constructor",register:true}),["register","book"]);assert.deepEqual(p({newPatients:"off",existingPatients:"portal",register:true}),["off","portal"]);
});
test("new patients off: no registration, no booking, and no chart is made; existing patients still book",async()=>{
 const s=await site("off",{newPatients:"off"});assert.equal(s.info.register,false);
 await assert.rejects(s.register(),{status:404});await assert.rejects(s.book({who:"new"}),{status:403});await assert.rejects(s.book({who:"existing"}),{status:422});await assert.rejects(s.book({}),{status:422},"an older open page can't get around it");
 assert.equal(await s.mine(),1);assert.equal((await s.book(robin)).booked,true);assert.equal(await s.mine(),1);
});
test("register then book: the registration books; someone who only says they're existing can't",async()=>{
 const s=await site("reg",{newPatients:"register"});await assert.rejects(s.book({who:"existing"}),e=>e.status===422&&/register as a new patient/.test(e.message));await assert.rejects(s.book({who:"new"}),{status:403});
 const r=await s.register();assert.equal((await s.book({registration:r.token})).booked,true);assert.equal((await s.book({who:"existing"})).booked,true,"now on file");
});
test("register only: registering doesn't open booking until the clinic has scheduled them",async()=>{
 const s=await site("only",{newPatients:"registerOnly"}),r=await s.register();await assert.rejects(s.book({registration:r.token}),{status:403});await assert.rejects(s.book({who:"existing"}),{status:422});
 const p=(await all("patients")).find(x=>x.clinic==="only"&&x.name==="Casey Newperson");await store.commit([rec("appointments",{id:"a-only",clinic:"only",patient:p.id,date:"2026-01-05",time:"09:00",status:"Completed"})]);assert.equal((await s.book({who:"existing"})).booked,true);
});
test("existing patients can be sent to the portal or asked to call",async()=>{
 for(const existingPatients of ["portal","off"]){const s=await site(existingPatients+"x",{newPatients:"book",existingPatients});assert.equal(s.info.start.existingPatients,existingPatients);await assert.rejects(s.book(robin),{status:403});assert.equal((await s.book({who:"new"})).booked,true)}
});
test("wrong guesses use up the hourly limit, and messages are trimmed",async()=>{
 const s=await site("lim",{newPatients:"off",newMessage:" "+"x".repeat(900)});assert.equal(s.info.start.newMessage.length,300);
 for(let i=0;i<5;i++)await assert.rejects(s.book({who:"existing",name:"Guess Person"+i},"10.9.8.7"),{status:422});await assert.rejects(s.book(robin,"10.9.8.7"),{status:429});
});
