import {test} from "node:test";
import assert from "node:assert/strict";
// Fictional data only.
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";process.env.EDGE_SMS="mock";
const {store}=await import("../lib/store.mjs");
const {publicRegister,publicBook,publicBookInfo,runPacketReminders,openSignLink}=await import("../lib/api.mjs");
const {createRequire}=await import("node:module");const BC=createRequire(import.meta.url)("../dist/booking-core.js");
const every=[0,1,2,3,4,5,6];
const clinic={id:"c1",name:"Test clinic",phone:"6155550199",booking:{slug:"test-clinic-abcd",enabled:true,register:true},scheduling:{online:true,timezone:"America/Chicago",horizon:30,lead:0,step:30,hours:every.map(d=>({day:d,open:true,periods:[{start:"08:00",end:"17:00"}]})),providers:[{name:"Dr Example",active:true,days:every}],types:[{id:"t1",name:"Initial evaluation",duration:30,active:true,online:true,modes:["In person"]}]}};
const rec=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,rid:item.id,clinic:item.clinic||item.id,patient:coll==="patients"?item.id:"",data:JSON.stringify(item)}});
const existing={id:"p1",clinic:"c1",name:"Robin Example",dob:"1980-05-05",phone:"6155550198",email:"",address:"",medications:[],smsConsent:"Yes",smsOptOut:true};
await store.commit([rec("clinics",clinic),rec("clinics",{...clinic,id:"c2",booking:{slug:"off-clinic-abcd",enabled:true}}),rec("patients",existing)]);
const good={slug:"test-clinic-abcd",first:"Casey",last:"Newperson",dob:"1990-02-03",sexAtBirth:"Female",phone:"(615) 555-0100",email:"casey@example.invalid",addr1:"1 Test Street",city:"Nashville",state:"TN",zip:"37201",smsConsent:true,smsConsentConfirmed:true,attest:true};
const all=async coll=>(await store.query("records",[["coll",coll]])).map(r=>JSON.parse(r.data));
let n=0;const ip=()=>"10.0.0."+(++n);
const info=await publicBookInfo({slug:good.slug},ip());
function slot(){const now=BC.clinicNow("America/Chicago").date;for(let i=1;i<30;i++){const date=BC.dateShift(now,i),s=BC.slots(info.scheduling,[],date,"t1","",undefined,"In person");if(s.length>4)return {date,times:s.map(x=>x.time)}}throw new Error("no slots: "+JSON.stringify(info.scheduling.hours[0]))}
test("the link must be turned on, and incomplete or automated submissions are refused",async()=>{
 await assert.rejects(publicRegister({...good,slug:"off-clinic-abcd"},ip()),{status:404});
 for(const bad of [{first:""},{dob:"2999-01-01"},{dob:"1990-02-30"},{sexAtBirth:"x"},{phone:"12"},{email:"nope"},{addr1:""},{state:"ZZ"},{zip:"12"},{attest:false},{pcpStatus:"Yes"},{emergencyName:"Test Contact"},{emergencyName:"Test Contact",emergencyRelationship:"Friend",emergencyPhone:"123"},{emergencyPhone:{number:"6155550101"}},{website:"spam"}])await assert.rejects(publicRegister({...good,...bad},ip()),{status:400},JSON.stringify(bad));
 assert.equal((await all("patients")).length,1);assert.equal((await all("tasks")).length,0);
});
test("a minor needs a parent or guardian",async()=>{
 const dob=(new Date().getFullYear()-10)+"-01-01";
 await assert.rejects(publicRegister({...good,first:"Sam",dob},ip()),{status:400});
 await publicRegister({...good,first:"Sam",dob,guardian:"Pat Newperson",relationship:"Mother"},ip());
 assert.deepEqual((await all("patients")).find(p=>p.name==="Sam Newperson").registeredBy,{name:"Pat Newperson",relationship:"Mother"});
});
test("registering creates one patient and a front desk task, then books once with the token",async()=>{
 const emergency={name:"Morgan Example",relationship:"Friend",phone:"615-555-0134"};
 const r=await publicRegister({...good,emergencyName:emergency.name,emergencyRelationship:emergency.relationship,emergencyPhone:emergency.phone,clinic:"c2",portalAccess:{status:"Active"},id:"evil"},ip());assert.deepEqual(Object.keys(r).sort(),["registered","token"]);
 const p=(await all("patients")).find(x=>x.name==="Casey Newperson");
 assert.equal(p.clinic,"c1");assert.notEqual(p.id,"evil");assert.equal(p.portalAccess.status,"No access");assert.equal(p.address,"1 Test Street, Nashville, TN 37201");assert.equal(p.smsConsent,"Yes");assert.ok(p.smsConsentAt);assert.match(p.smsConsentSource,/affirmative confirmation/);assert.equal(p.smsConsentDisclosure,BC.registrationSmsDisclosure(clinic.name,good.phone));assert.deepEqual(p.registration.emergency,emergency);assert.equal(p.registration.history[0].by,"Online registration");assert.equal(p.registration.primary.status,"Not verified");
 let t=(await all("tasks")).find(x=>x.patient===p.id);assert.equal(t.team,"Front desk");assert.match(t.details,/none booked yet/);assert.match(t.details,/Emergency contact: Morgan Example · Friend · 615-555-0134/);
 const {date,times}=slot(),b={slug:good.slug,registration:r.token,typeId:"t1",mode:"In person",date,time:times[0],name:"Robin Example",dob:"1980-05-05"};
 await assert.rejects(publicBook({...b,registration:"wrong"},ip()),{status:410});
 const booked=await publicBook(b,ip());assert.equal(booked.booked,true);
 const f=await openSignLink({token:booked.formsToken,dob:good.dob},ip());assert.equal(f.patient.name,"Casey Newperson");assert.equal(f.needsHistory,true);
 await assert.rejects(openSignLink({token:booked.formsToken,dob:"1990-02-04"},ip()),{status:403});
 const a=(await all("appointments")).find(x=>x.date===date&&x.time===times[0]);assert.equal(a.patient,p.id);assert.equal(a.source,"Online registration link");
 t=(await all("tasks")).find(x=>x.patient===p.id);assert.match(t.details,/Initial evaluation on/);assert.equal(t.events.length,2);
 await assert.rejects(publicBook({...b,time:times[2]},ip()),{status:410});
});
test("an existing patient's chart is never changed or revealed",async()=>{
 const before=JSON.stringify((await all("patients")).find(p=>p.id==="p1"));
 const r=await publicRegister({...good,first:"robin",last:"EXAMPLE",dob:"1980-05-05",email:"other@example.invalid",emergencyName:"Submitted Contact",emergencyRelationship:"Sibling",emergencyPhone:"6155550121"},ip());
 assert.deepEqual(Object.keys(r).sort(),["registered","token"]);
 const {date,times}=slot(),b=await publicBook({slug:good.slug,registration:r.token,typeId:"t1",mode:"In person",date,time:times[3]},ip());
 assert.equal(b.formsSent,false);assert.equal(b.formsToken,"");assert.equal(b.photoToken,"");assert.equal(b.photoId,null);
 assert.equal(JSON.stringify((await all("patients")).find(p=>p.id==="p1")),before);
 assert.equal((await all("patients")).filter(p=>/robin example/i.test(p.name)).length,1);
 const t=(await all("tasks")).find(x=>x.patient==="p1");assert.equal(t.priority,"High");assert.match(t.details,/NOT changed/);assert.match(t.details,/other@example\.invalid/);assert.match(t.details,/Emergency contact: Submitted Contact · Sibling · 6155550121/);
});
test("declined text preference for a matched patient is respected for the new visit without changing the existing chart",async()=>{
 const {smsOutbox}=await import("../lib/sms.mjs");
 const p={id:"pPriorConsent",clinic:"c1",name:"Prior Consent",dob:"1982-05-05",phone:"6155550177",email:"",smsConsent:"Yes",smsOptOut:false};
 await store.commit([rec("patients",p)]);
 const before=smsOutbox.length;
 const r=await publicRegister({...good,first:"Prior",last:"Consent",dob:p.dob,smsConsent:false,smsConsentConfirmed:false},ip());
 const {date,times}=slot();const b=await publicBook({slug:good.slug,registration:r.token,typeId:"t1",mode:"In person",date,time:times[4]},ip());
 const a=(await all("appointments")).find(x=>x.patient===p.id);
 assert.equal(b.booked,true);assert.equal(a.smsReminderOptOut,true);
 assert.deepEqual((await all("patients")).find(x=>x.id===p.id),p);
 assert.equal(smsOutbox.length,before,"prior chart consent cannot cause a booking SMS when this registration declined");
});
test("text preference defaults safely without separate affirmative confirmation; explicit opt-outs remain no",async()=>{
 for(const [first,sms] of [["PreferenceOnly",{smsConsent:true,smsConsentConfirmed:undefined}],["Declined",{smsConsent:false,smsConsentConfirmed:false}],["Conflicting",{smsConsent:false,smsConsentConfirmed:true}],["Missing",{smsConsent:undefined,smsConsentConfirmed:undefined}]]){
  await publicRegister({...good,first,...sms},ip());
  const p=(await all("patients")).find(x=>x.name===first+" Newperson");
  assert.equal(p.smsConsent,"No");assert.ok(!p.smsConsentAt&&!p.smsConsentDisclosure);
  const t=(await all("tasks")).find(x=>x.patient===p.id);assert.match(t.details,/OK to text: No/);
 }
});
test("the regular registration details are kept, and choosing insurance never records a plan",async()=>{
 await publicRegister({...good,first:"Full",marital:"Married",phone2:"615-555-0111",phone2Type:"Work",pcpStatus:"Yes",pcpName:"Dr Primary",pcpPractice:"Test Practice",payment:"Self pay"},ip());
 let p=(await all("patients")).find(x=>x.name==="Full Newperson");assert.equal(p.marital,"Married");assert.equal(p.phone2,"615-555-0111");assert.equal(p.phone2Type,"Work");assert.equal(p.pcp.name,"Dr Primary");assert.equal(p.ins,"Self pay");
 await publicRegister({...good,first:"Insured",payment:"Insurance",marital:"<b>"},ip());
 p=(await all("patients")).find(x=>x.name==="Insured Newperson");assert.equal(p.ins,"Not documented");assert.equal(p.marital,"");assert.equal(p.registration,undefined,"no contact submitted is accepted, without inventing a record");
 assert.match((await all("tasks")).find(x=>x.patient===p.id).details,/collect the insurance details/);
});
test("people who register without booking are sent their forms once; matches and booked visits are not",async()=>{
 const {mockMail}=await import("../lib/mailer.mjs");
 await publicRegister({...good,first:"Nobook",email:"nobook@example.invalid"},ip());
 const to=e=>mockMail.filter(m=>m.to===e);
 await runPacketReminders(true);assert.equal(to("nobook@example.invalid").length,0,"not while they may still be booking");
 for(const r of await store.query("registrationLinks",[["status","open"]])){const {_id,...f}=r;await store.commit([{coll:"registrationLinks",id:_id,fields:{...f,expiresAt:"2020-01-01T00:00:00.000Z"}}])}
 const pt=(await all("patients")).find(x=>x.name==="Robin Example");await publicRegister({...good,first:"Robin",last:"Example",dob:"1980-05-05",email:"stranger@example.invalid"},ip());
 for(const r of await store.query("registrationLinks",[["status","open"]])){const {_id,...f}=r;await store.commit([{coll:"registrationLinks",id:_id,fields:{...f,expiresAt:"2020-01-01T00:00:00.000Z"}}])}
 await runPacketReminders(true);await runPacketReminders(true);
 assert.equal(to("nobook@example.invalid").length,1);assert.match(to("nobook@example.invalid")[0].text,/haven.t booked a visit yet/);assert.match(to("nobook@example.invalid")[0].text,/\/sign\//);
 assert.equal(to("stranger@example.invalid").length,0);assert.equal((await store.query("registrationLinks",[["status","open"]])).length,0);assert.ok(pt);
 const n=(await all("patients")).find(x=>x.name==="Nobook Newperson");assert.match(JSON.stringify((await all("tasks")).find(x=>x.patient===n.id).events),/forms emailed/);
});
test("repeat registrations from one connection are limited",async()=>{
 for(let i=0;i<5;i++)await publicRegister({...good,first:"Repeat"+i},"10.9.9.9");
 await assert.rejects(publicRegister({...good,first:"Repeat9"},"10.9.9.9"),{status:429});
});
