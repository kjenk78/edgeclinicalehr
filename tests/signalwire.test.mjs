import {test} from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
process.env.EDGE_STORE="memory";
process.env.EDGE_AUTH="mock";
Object.assign(process.env,{
 SIGNALWIRE_CLINIC_ID:"clinic-a",SIGNALWIRE_SPACE:"fictional.signalwire.com",
 SIGNALWIRE_PROJECT_ID:"12345678-abcd-1234-abcd-123456789abc",
 SIGNALWIRE_API_TOKEN:"fake-token",SIGNALWIRE_SIGNING_KEY:"fake-signing-key",
 SIGNALWIRE_FROM:"+16155550100",SIGNALWIRE_TEST_TO:"+16155550101",
 SIGNALWIRE_MODE:"pilot",SIGNALWIRE_LIVE_APPROVED:"false", SIGNALWIRE_BRAND:"Fictional Clinic",SIGNALWIRE_HELP_PHONE:"+16155550109"
});
delete process.env.EDGE_SMS;
for(const k of Object.keys(process.env))if(k.startsWith("TWILIO_"))delete process.env[k];
const {signalwireConfig,smsConfigured,smsSender,sendSms,signalwireInbound,smsSuppressed,signalwireDelivery,signalwireStatusFor} = await import("../lib/sms.mjs");
const {store}=await import("../lib/store.mjs");
const {smsStatus,smsTest,smsInbox,smsReview,smsAdministrativeText}=await import("../lib/api.mjs");
let requests=[];
globalThis.fetch=async(url,options)=>{requests.push({url,options});return {ok:true,status:201,json:async()=>({sid:"SMfictional",status:"queued"})}};
const clinic=(id,access)=>({coll:"records",id:"clinics__"+id,fields:{coll:"clinics",clinic:id,rid:id,data:JSON.stringify({id,name:"Fictional Clinic",access})}});
await store.commit([clinic("clinic-a"),clinic("clinic-b"),clinic("clinic-x",{status:"Suspended"})]);
const admin={kind:"admin",uid:"admin",role:"Administrator"};
test("pilot uses SignalWire only for the designated staff device, no real patient sends",async()=>{
 assert.equal(smsConfigured("clinic-a"),false);
 assert.equal(smsConfigured("clinic-a",true),true);
 assert.equal(smsConfigured("clinic-b",true),false);
 assert.equal(smsSender("clinic-a").pilot,true);
 await assert.rejects(sendSms("+16155550102","patient information",{clinic:"clinic-a"}),/isn't connected/);
 await assert.rejects(sendSms("+16155550102","test",{clinic:"clinic-a",test:true}),/designated staff/);
 const result=await sendSms("+16155550101","NOT to be sent",{clinic:"clinic-a",test:true});
 assert.equal(result.provider,"SignalWire");
 const req=requests.at(-1);assert.match(req.url,/^https:\/\/fictional\.signalwire\.com\/api\/laml\//);
 assert.equal(req.options.redirect,"error");
 assert.equal(req.options.body.get("From"),"+16155550100");
 assert.match(req.options.body.get("Body"),/connection test only/);
 assert.ok(!req.options.body.get("Body").includes("NOT to be sent"));
});
test("selected clinic only; existing Twilio routing stays available in pilot",async()=>{
 Object.assign(process.env,{TWILIO_ACCOUNT_SID:"ACfictional",TWILIO_AUTH_TOKEN:"fake",TWILIO_FROM:"+16155550103"});
 await sendSms("+16155550102","ordinary existing Twilio message",{clinic:"clinic-b"});
 assert.match(requests.at(-1).url,/api\.twilio\.com/);
 await sendSms("+16155550102","ordinary existing Twilio message",{clinic:"clinic-a"});
 assert.match(requests.at(-1).url,/api\.twilio\.com/);
 const status=await smsStatus(admin,"clinic-a");assert.equal(status.pilot,true);assert.equal(status.provider,"Twilio");assert.ok(!JSON.stringify(status).includes("fake-token"));
 await assert.rejects(smsStatus({kind:"staff",clinic:"clinic-b"},"clinic-a"),/Not allowed/);
 await assert.rejects(smsTest(admin,{clinic:"clinic-x",to:"6155550101"}),/Active clinic/);
 for(const k of Object.keys(process.env))if(k.startsWith("TWILIO_"))delete process.env[k];
});
test("invalid host, missing signing key and unapproved live mode fail closed; no fallbacks",async()=>{
 process.env.SIGNALWIRE_SPACE="fictional.signalwire.com.evil.example";
 assert.equal(smsConfigured("clinic-a",true),false);
 process.env.SIGNALWIRE_SPACE="fictional.signalwire.com";
 process.env.SIGNALWIRE_MODE="live";
 assert.equal(smsConfigured("clinic-a"),false);
 let n=requests.length;
 await assert.rejects(sendSms("+16155550102","test",{clinic:"clinic-a"}),/not ready/);
 assert.equal(requests.length,n);
 process.env.SIGNALWIRE_LIVE_APPROVED="true";
 assert.equal(smsConfigured("clinic-a"),true);
 await sendSms("+16155550102","fictional reminder",{clinic:"clinic-a"});
 assert.match(requests.at(-1).url,/fictional\.signalwire\.com/);
 process.env.SIGNALWIRE_MODE="pilot";process.env.SIGNALWIRE_LIVE_APPROVED="false";
});
function callback(from,body,extra={}){
 const sw=signalwireConfig("clinic-a");
 const f={AccountSid:sw.project,From:from,To:sw.from,MessageSid:"SMfictional-123456789",Body:body,...extra};
 return [createHmac("sha1",sw.signingKey).update(sw.url+Object.keys(f).sort().map(k=>k+f[k]).join("")).digest("base64"),new URLSearchParams(f).toString()];
}
test("signed STOP persists suppression scoped to clinic and recipient; invalid callbacks rejected",async()=>{
 const [signature,raw]=callback("+16155550101","STOP");
 await assert.rejects(signalwireInbound("bad",raw),/Invalid/);
 await assert.rejects(signalwireInbound(signature,raw+"&Body=HELP"),/Invalid/);
 await assert.rejects(signalwireInbound(...callback("+16155550101","STOP",{To:"+16155550104"})),/Invalid/);
 assert.equal(await smsSuppressed("clinic-a","+16155550101"),false);
 assert.equal(await signalwireInbound(signature,raw),"<Response></Response>");
 assert.equal(await smsSuppressed("clinic-a","+16155550101"),true);
 assert.equal(await smsSuppressed("clinic-b","+16155550101"),false);
 await assert.rejects(sendSms("+16155550101","test",{clinic:"clinic-a",test:true}),/opted out/);
 await signalwireInbound(...callback("+16155550101","UNSTOP"));
 assert.equal(await smsSuppressed("clinic-a","+16155550101"),true);
 await signalwireInbound(...callback("+16155550102","Please don't text me anymore",{MessageSid:"SMfictional-234567890"}));
 assert.equal(await smsSuppressed("clinic-a","+16155550102"),true);
 const logs=await store.query("records",[["coll","smsLog"]]);
 assert.ok(logs.length>=2);
 assert.ok(!JSON.stringify(logs).includes("don't text"));
 assert.ok(!JSON.stringify(logs).includes("+16155550102"));
});

function signedDelivery(status,extra={}) {
 const sw=signalwireConfig("clinic-a");
 const f={AccountSid:sw.project,From:sw.from,To:"+16155550108",MessageSid:"SMfictional-status-123",MessageStatus:status,Body:"secret link example",...extra};
 return [createHmac("sha1",sw.signingKey).update(sw.statusUrl+Object.keys(f).sort().map(k=>k+f[k]).join("")).digest("base64"),new URLSearchParams(f).toString()];
}
test("status callbacks are signed, scoped, deduplicated and never store message bodies",async()=>{
 await assert.rejects(signalwireDelivery(...signedDelivery("sent",{From:"+16155550103"})),/Invalid/);
 await assert.rejects(signalwireDelivery("bad",signedDelivery("sent")[1]),/Invalid/);
 await signalwireDelivery(...signedDelivery("delivered"));
 await signalwireDelivery(...signedDelivery("sent"));
 await signalwireDelivery(...signedDelivery("delivered"));
 assert.equal((await signalwireStatusFor("clinic-a","SMfictional-status-123")).status,"delivered");
 assert.equal(await signalwireStatusFor("clinic-b","SMfictional-status-123"),null);
 const events=await store.query("smsDeliveryEvents");
 assert.equal(events.length,2);assert.ok(!JSON.stringify(events).includes("secret link"));
});
const patient=(id,clinic,phone,consent="Yes")=>({coll:"records",id:"patients__"+id,fields:{coll:"patients",clinic,patient:id,rid:id,data:JSON.stringify({id,clinic,name:"Fictional "+id,phone,smsConsent:consent})}});
test("reply inbox is restricted, content retention off by default, and re-consent resolves only reviewed event",async()=>{
 await store.commit([patient("p1","clinic-a","+16155550105"),patient("p2","clinic-b","+16155550105")]);
 process.env.SIGNALWIRE_MODE="live";process.env.SIGNALWIRE_LIVE_APPROVED="true";
 const first=callback("+16155550105","please stop messaging",{MessageSid:"SMfictional-345678901"});
 await signalwireInbound(...first);
 await signalwireInbound(...first);
 const inbox=await smsInbox(admin,"clinic-a"),reply=inbox.replies.find(r=>r.masked.endsWith("0105"));
 assert.equal(inbox.replies.filter(r=>r.masked.endsWith("0105")).length,1);
 assert.equal(reply.body,"");assert.equal(reply.candidates.length,1);assert.equal(reply.candidates[0].id,"p1");
 await assert.rejects(smsInbox({kind:"patient",clinic:"clinic-a"},"clinic-a"),/administrator/);
 await assert.rejects(smsInbox({kind:"staff",role:"Subadministrator",clinic:"clinic-b"},"clinic-a"),/Not allowed/);
 await smsReview(admin,{clinic:"clinic-a",event:reply.id,action:"acknowledge"});
 assert.equal(await smsSuppressed("clinic-a","+16155550105"),true);
 await assert.rejects(smsReview(admin,{clinic:"clinic-a",event:reply.id,action:"resume",confirmed:true,carrierConfirmed:false}),/Verify/);
 const data={clinic:"clinic-a",event:reply.id,action:"resume",patient:"p1",confirmed:true,carrierConfirmed:true,evidence:"Verified in person and carrier checked"};
 await assert.rejects(smsReview(admin,{...data,patient:"p2"}),/unique/);
 await smsReview(admin,data);
 assert.equal(await smsSuppressed("clinic-a","+16155550105"),false);
 await signalwireInbound(...first);assert.equal(await smsSuppressed("clinic-a","+16155550105"),false);
 process.env.SIGNALWIRE_REPLY_BODY_APPROVED="true";
 await signalwireInbound(...callback("+16155550105","new fictional reply",{MessageSid:"SMfictional-456789012"}));
 assert.equal(await smsSuppressed("clinic-a","+16155550105"),true);
 assert.ok((await smsInbox(admin,"clinic-a")).replies.some(r=>r.body==="new fictional reply"));
 process.env.SIGNALWIRE_REPLY_BODY_APPROVED="false";
 assert.ok((await smsInbox(admin,"clinic-a")).replies.every(r=>!r.body));
});
test("administrative text templates enforce clinic, consent and idempotency",async()=>{
 await store.commit([patient("p3","clinic-a","+16155550106"),patient("p4","clinic-a","+16155550107","No")]);
 const d={clinic:"clinic-a",patient:"p3",template:"contact",request:"administrative-request-001",confirmed:true};
 await assert.rejects(smsAdministrativeText({kind:"staff",role:"Nurse",clinic:"clinic-a"},d),/administrator/);
 await assert.rejects(smsAdministrativeText(admin,{...d,patient:"p2"}),/Patient not found/);
 await assert.rejects(smsAdministrativeText(admin,{...d,patient:"p4"}),/consent/);
 await assert.rejects(smsAdministrativeText(admin,{...d,template:"custom clinical message"}),/template/);
 const r=await smsAdministrativeText(admin,d);assert.equal(r.accepted,true);
 const req=requests.at(-1);
 assert.match(req.options.body.get("Body"),/Please call/);
 assert.match(req.options.body.get("StatusCallback"),/signalwire\/delivery$/);
 await assert.rejects(smsAdministrativeText(admin,d),/already attempted/);
 await signalwireInbound(...callback("+16155550106","STOP",{MessageSid:"SMfictional-567890123"}));
 await assert.rejects(smsAdministrativeText(admin,{...d,request:"administrative-request-002"}),/paused/);
});
test("HELP response gives safe support phone, signed replay does not reply again",async()=>{
 const cb=callback("+16155550108","HELP",{MessageSid:"SMfictional-678901234"});
 assert.match(await signalwireInbound(...cb),/Fictional Clinic: For assistance call/);
 assert.equal(await signalwireInbound(...cb),"<Response></Response>");
 assert.equal(await smsSuppressed("clinic-a","+16155550108"),false);
});
