import {test} from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";
process.env.EDGE_AUTH="mock";
process.env.EDGE_SMS="mock";
const {store}=await import("../lib/store.mjs");
const {reminderStage,smsQuiet,dispatchVisitReminders}=await import("../lib/telehealth-reminders.mjs");
const {runTelehealthReminders,checkVisitLink}=await import("../lib/api.mjs");
const {smsOutbox}=await import("../lib/sms.mjs");
const time=s=>Date.parse(s);
const a={id:"a",clinic:"c",patient:"p",mode:"Telehealth",status:"Scheduled",date:"2026-12-24",time:"14:00"};
const tz="America/Chicago";
test("24 hours prior and morning local time; no after start, cancelled, in-person or invented dates",()=>{
 assert.equal(reminderStage(a,time("2026-12-23T19:59:00Z"),tz),null);
 assert.equal(reminderStage(a,time("2026-12-23T20:00:00Z"),tz),"day-before");
 assert.equal(reminderStage(a,time("2026-12-24T13:59:00Z"),tz),null);
 assert.equal(reminderStage(a,time("2026-12-24T14:00:00Z"),tz),"morning");
 assert.equal(reminderStage(a,time("2026-12-24T20:00:00Z"),tz),null);
 for(const x of [{status:"Cancelled"},{status:"Completed"},{mode:"In person"},{date:"2026-02-30"}])assert.equal(reminderStage({...a,...x},time("2026-12-23T20:00Z"),tz),null);
 assert.equal(reminderStage({...a,date:"2027-03-14",time:"14:00"},time("2027-03-13T19:00Z"),tz),"day-before");
 assert.equal(reminderStage({...a,time:"08:30"},time("2026-12-24T13:00Z"),tz),"morning");
 assert.equal(smsQuiet(time("2026-12-24T13:00Z"),tz),true);
});
test("two independent channels and stages, cross-worker dedup, reschedule, opt-out and failure isolation",async()=>{
 let current={...a,id:"two"},consent=true,posted=[];
 const lookup=async()=>({a:current,clinicZone:tz,patientZone:tz});
 const run=now=>dispatchVisitReminders({store,appointments:[current],lookup,allowed:async(ctx,via)=>via==="email"||consent,
 deliver:async(ctx,via,stage)=>{posted.push([ctx.a.time,via,stage]);if(via==="email"&&ctx.a.time==="15:00")throw Error("uncertain delivery");},now});
 await Promise.all([run(time("2026-12-23T20:00Z")),run(time("2026-12-23T20:00Z"))]);
 assert.equal(posted.length,2);
 await run(time("2026-12-24T14:00Z"));
 await run(time("2026-12-24T14:15Z"));
 assert.equal(posted.length,4);
 current={...current,time:"15:00"};consent=false;
 await run(time("2026-12-24T14:30Z"));await run(time("2026-12-24T14:45Z"));
 assert.equal(posted.length,5);assert.deepEqual(posted.at(-1),["15:00","email","morning"]);
 current={...current,status:"Cancelled"};consent=true;await run(time("2026-12-24T15:00Z"));assert.equal(posted.length,5);
});
const row=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,clinic:coll==="clinics"?item.id:item.clinic,data:JSON.stringify(item)}});
test("actual scheduled SMS includes a secure appointment-bound join link, opt-out and video gate",async()=>{
 // Use a future appointment relative to current time so generated link remains valid.
 const clinic={id:"test-c",name:"Fictional Clinic",scheduling:{timezone:tz}};
 const p={id:"test-p",clinic:clinic.id,phone:"6155550100",email:"fictional@example.invalid",smsConsent:"Yes",dob:"1980-01-01",timeZone:"America/New_York",portalAccess:{status:"Enabled"}};
 const appt={...a,id:"test-a",clinic:clinic.id,patient:p.id};
 await store.commit([row("clinics",clinic),row("patients",p),row("appointments",appt)]);
 const mail=[];
 const opts={mailAvailable:true,emailSender:async m=>mail.push(m),env:{EDGE_TELEHEALTH_REMINDER_CLINICS:clinic.id,EDGE_TELEHEALTH_REMINDER_CHANNELS:"email,text"},now:time("2026-12-23T20:00Z"),videoAvailable:async()=>false};
 await runTelehealthReminders(opts);assert.equal(smsOutbox.length,0);assert.equal(mail.length,0);
 opts.videoAvailable=async()=>true;
 await runTelehealthReminders(opts);await runTelehealthReminders(opts);
 assert.equal(smsOutbox.length,1);assert.equal(mail.length,1);
 assert.equal(mail[0].to,p.email);assert.match(mail[0].text,/Thu, Dec 24, 3:00 PM EST/);
 const emailToken=mail[0].text.match(/\/visit#([\w-]+)/)[1];
 assert.equal((await checkVisitLink({link:emailToken,dob:p.dob},"test-email-ip")).appointment,appt.id);
 assert.match(smsOutbox[0].body,/Thu, Dec 24, 3:00 PM EST/);
 const token=smsOutbox[0].body.match(/\/visit#([\w-]+)/)[1];
 assert.equal((await checkVisitLink({link:token,dob:p.dob},"test-ip")).appointment,appt.id);
 await store.commit([row("patients",{...p,smsOptOut:true})]);
 await runTelehealthReminders({...opts,now:time("2026-12-24T14:00Z")});
 assert.equal(smsOutbox.length,1);assert.equal(mail.length,2);
});

test("same-day booking bypasses the morning wait, not clinic date or visit eligibility",()=>{
 const now=time("2026-12-24T12:00Z");
 assert.equal(reminderStage(a,now,tz,true),"morning");
 assert.equal(reminderStage(a,now,tz),null);
 assert.equal(reminderStage(a,time("2026-12-23T20:00Z"),tz,true),null);
 assert.equal(reminderStage(a,time("2026-12-24T20:00Z"),tz,true),null);
 assert.equal(reminderStage({...a,status:"Cancelled"},now,tz,true),null);
});

test("staff and portal booking saves send both channels immediately once, reschedule sends current links",async(t)=>{
 t.mock.timers.enable({apis:["Date"],now:time("2026-12-24T13:00Z")});
 const {saveRecords}=await import("../lib/api.mjs");
 const hours=[0,1,2,3,4,5,6].map(()=>({open:true,periods:[{start:"08:00",end:"18:00"}]}));
 const clinic={id:"same-c",name:"Fictional Same Day Clinic",scheduling:{timezone:tz,online:true,horizon:60,lead:0,step:15,hours,telehealth:{enabled:true,hours},providers:[{name:"Portal provider",active:true,days:[0,1,2,3,4,5,6]}],types:[{id:"follow",name:"Follow-up",active:true,online:true,duration:30,modes:["Telehealth","In person"]}]}};
 const p={id:"same-p",clinic:clinic.id,phone:"6155550101",email:"same@example.invalid",smsConsent:"Yes",dob:"1980-01-01",timeZone:"America/New_York",portalAccess:{status:"Enabled"}};
 const appt={...a,id:"same-a",clinic:clinic.id,patient:p.id};
 await store.commit([row("clinics",clinic),row("patients",p)]);
 const mail=[],initial=smsOutbox.length;
 const opts={mailAvailable:true,emailSender:async m=>mail.push(m),env:{EDGE_TELEHEALTH_REMINDER_CLINICS:clinic.id,EDGE_TELEHEALTH_REMINDER_CHANNELS:"email,text"},now:time("2026-12-24T13:00Z"),videoAvailable:async()=>true};
 const staff={kind:"staff",clinic:clinic.id,uid:"s",role:"Front desk"};
 const save=(item,me=staff)=>saveRecords(me,{upserts:[{coll:"appointments",item}]},opts);
 await save(appt);assert.equal(mail.length,1);assert.equal(smsOutbox.length,initial+1);
 assert.equal((await checkVisitLink({link:mail[0].text.match(/\/visit#([\w-]+)/)[1],dob:p.dob},"same-day-mail-ip")).appointment,appt.id);
 await save({...appt,reason:"updated note"});assert.equal(mail.length,1);
 await runTelehealthReminders({...opts,now:time("2026-12-24T14:00Z")});assert.equal(mail.length,1);assert.equal(smsOutbox.length,initial+1);
 await save({...appt,time:"15:00"});assert.equal(mail.length,2);
 await save({...appt,id:"future",date:"2026-12-25"});assert.equal(mail.length,2);
 await save({...appt,id:"in-person",mode:"In person"});assert.equal(mail.length,2);
 await save({...appt,id:"past",time:"06:00"});assert.equal(mail.length,2);
 await save({...appt,id:"portal",typeId:"follow",provider:"Portal provider",time:"16:00"},{kind:"patient",clinic:clinic.id,recordId:p.id,uid:"patient"});
 assert.equal(mail.length,3);assert.equal(smsOutbox.length,initial+3);
 const attempts=(await store.query("telehealthReminderAttempts",[["clinic",clinic.id]])).filter(x=>x.trigger==="same-day-booking");
 assert.equal(attempts.length,6);assert.ok(attempts.every(x=>x.status==="sent"));
});

test("public booking commits first and immediately sends secure email and text; transport error never fails booking",async(t)=>{
 t.mock.timers.enable({apis:["Date"],now:time("2026-12-24T16:00Z")});
 try{
 const {publicBook}=await import("../lib/api.mjs");
 const days=[0,1,2,3,4,5,6],hours=days.map(day=>({day,open:true,periods:[{start:"08:00",end:"17:00"}]}));
 const clinic={id:"pub-c",name:"Fictional Book Clinic",booking:{slug:"same-day-book-test",enabled:true},scheduling:{online:true,timezone:tz,horizon:30,lead:0,step:30,hours,telehealth:{enabled:true,hours},providers:[{name:"Test Clinician",active:true,days}],types:[{id:"type",name:"Follow-up",duration:30,active:true,online:true,modes:["Telehealth"]}]}};
 await store.commit([row("clinics",clinic)]);
 const mail=[],initial=smsOutbox.length,opts={mailAvailable:true,emailSender:async m=>{mail.push(m);const token=m.text.match(/\/visit#([\w-]+)/)[1];const link=await checkVisitLink({link:token,dob:"1980-01-01"},"pub-mail");assert.ok(link.appointment);throw Error("simulate uncertain SMTP outcome")},env:{EDGE_TELEHEALTH_REMINDER_CLINICS:clinic.id,EDGE_TELEHEALTH_REMINDER_CHANNELS:"email,text"},videoAvailable:async()=>true};
 const result=await publicBook({slug:clinic.booking.slug,name:"Test Newperson",dob:"1980-01-01",phone:"6155550102",email:"public@example.invalid",smsConsent:true,typeId:"type",mode:"Telehealth",date:"2026-12-24",time:"14:00"},"public-book-test",opts);
 assert.equal(result.booked,true);assert.equal(mail.length,1);
 const texts=smsOutbox.slice(initial).filter(m=>m.body.includes("/visit#"));assert.equal(texts.length,1);
 const attempts=await store.query("telehealthReminderAttempts",[["clinic",clinic.id]]);
 assert.equal(attempts.length,2);assert.equal(attempts.find(x=>x.via==="email").status,"failed");assert.equal(attempts.find(x=>x.via==="text").status,"sent");
 }finally{t.mock.timers.reset()}
});
