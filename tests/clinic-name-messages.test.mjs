import {test} from "node:test";
import assert from "node:assert/strict";
// Fictional data only.
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";process.env.EDGE_SMS="mock";
const {store}=await import("../lib/store.mjs");
const {mockMail,fromHeader}=await import("../lib/mailer.mjs");
const {smsOutbox}=await import("../lib/sms.mjs");
const {invite,passwordReset,createSignLink,startPacket,runSmsReminders}=await import("../lib/api.mjs");
const me={kind:"admin",uid:"owner",role:"Administrator"},site="Riverside Test Clinic";
const rec=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,rid:item.id,clinic:item.clinic||item.id,patient:coll==="patients"?item.id:item.patient||"",data:JSON.stringify(item)}});
const soon=new Date(Date.now()+864e5).toISOString().slice(0,10);
await store.commit([rec("clinics",{id:"c1",name:site,phone:"6155550199",sms:{reminders:true,hoursBefore:48}}),
 rec("patients",{id:"p1",clinic:"c1",name:"Test Patient",dob:"1980-01-01",email:"pt@example.invalid",phone:"6155550100",smsConsent:"Yes"}),
 rec("staff",{id:"s1",clinic:"c1",name:"Test Staff",role:"Nurse",email:"staff@example.invalid"}),
 rec("appointments",{id:"a1",clinic:"c1",patient:"p1",date:soon,time:"12:00",status:"Scheduled",type:"Follow-up",mode:"In person"})]);
const last=e=>mockMail.filter(m=>m.to===e).at(-1);
test("the sender shows the clinic name and keeps the verified address",()=>{
 const from="EdgeClinical EHR <no-reply@example.invalid>";
 assert.equal(fromHeader(from,site),'"Riverside Test Clinic" <no-reply@example.invalid>');
 assert.equal(fromHeader(from,""),from);
 const bad=fromHeader(from,'Evil"\r\nBcc: x@example.invalid <a@b.c>');assert.ok(!/[\r\n]/.test(bad));assert.equal((bad.match(/</g)||[]).length,1);assert.ok(bad.endsWith("<no-reply@example.invalid>"));
 assert.match(fromHeader(from,"Clínica Prueba"),/^=\?UTF-8\?B\?.+\?= <no-reply@example\.invalid>$/);
});
test("patient emails come from the clinic; staff emails stay general",async()=>{
 await startPacket(me,{patient:"p1"});assert.equal(last("pt@example.invalid").fromName,site);assert.match(last("pt@example.invalid").subject,/Riverside Test Clinic/);
 await invite(me,{kind:"patient",email:"pt@example.invalid",recordId:"p1"});
 let m=last("pt@example.invalid");assert.equal(m.fromName,site);assert.equal(m.subject,"Set up your Riverside Test Clinic patient portal");assert.ok(!/EdgeClinical EHR/.test(m.text+m.html));
 await store.commit([{coll:"users",id:"u1",fields:{email:"pt@example.invalid",kind:"patient",clinic:"c1",recordId:"p1",status:"Active"}}]);
 await passwordReset({email:"pt@example.invalid",mode:"patient"});
 m=last("pt@example.invalid");assert.equal(m.subject,"Reset your Riverside Test Clinic patient portal password");assert.equal(m.fromName,site);
 await invite(me,{kind:"staff",email:"staff@example.invalid",recordId:"s1"});
 m=last("staff@example.invalid");assert.equal(m.fromName,"");assert.match(m.subject,/EdgeClinical EHR/);
});
test("texts start with the clinic name",async()=>{
 await startPacket(me,{patient:"p1",email:false});
 await store.commit([rec("signRequests",{id:"sr1",clinic:"c1",patient:"p1",formId:"f1",title:"Test form",status:"Pending"})]);
 await createSignLink(me,{patient:"p1",sms:true});
 assert.ok(smsOutbox.length);await runSmsReminders(true);
 for(const t of smsOutbox)assert.ok(t.body.startsWith(site+": "),t.body);
});
test("a short message name replaces the full clinic name for patients",async()=>{
 const full="Riverside Test Prescription Weight Loss",short="Riverside Test Nashville";
 await store.commit([rec("clinics",{id:"c1",name:full,messageName:short,phone:"6155550199",sms:{reminders:true,hoursBefore:48}}),rec("appointments",{id:"a2",clinic:"c1",patient:"p1",date:soon,time:"13:00",status:"Scheduled",type:"Follow-up",mode:"In person"}),rec("signRequests",{id:"sr2",clinic:"c1",patient:"p1",formId:"f2",title:"Test form",status:"Pending"})]);
 smsOutbox.length=0;await createSignLink(me,{patient:"p1",sms:true,email:true});await runSmsReminders(true);
 assert.ok(smsOutbox.length);for(const t of smsOutbox){assert.ok(t.body.startsWith(short+": "),t.body);assert.ok(!t.body.includes(full))}
 await invite(me,{kind:"patient",email:"pt@example.invalid",recordId:"p1"});
 const m=last("pt@example.invalid");assert.equal(m.fromName,short);assert.ok(!(m.subject+m.text+m.html).includes(full));
});
