import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
process.env.EDGE_STORE="memory";
process.env.EDGE_AUTH="mock";
process.env.SMS_CRON_KEY="test-key";
process.env.SMS_GATEWAYS_JSON=JSON.stringify({clinicA:{url:"https://private-gateway.example.invalid/3rdparty/v1",username:"fake",password:"fake",deviceId:"fake-device-A",webhookSecret:"test-signing-secret-123"}});
const {store}=await import("../lib/store.mjs");
const {smsApi,sweepSms,smsWebhook,normalizePhone,appointmentInstant,appointmentText,cronAllowed}=await import("../lib/sms.mjs");
const admin={kind:"admin",role:"Administrator",uid:"admin"};
const staff={kind:"staff",role:"Front desk",clinic:"clinicA",uid:"staff"};
const outsider={kind:"staff",role:"Clinician",clinic:"clinicB",uid:"outsider"};
const patient={kind:"patient",clinic:"clinicA",uid:"p",recordId:"pA"};
let sends=[],calls=[];
globalThis.fetch=async (url,options)=>{
  assert.ok(String(url).startsWith("https://private-gateway.example.invalid/3rdparty/v1/"),"Only mock gateway is permitted");
  calls.push({url,options});
  if(String(url).endsWith("/devices"))return new Response(JSON.stringify([{id:"fake-device-A",lastSeen:"test"}]));
  if(String(url).endsWith("/messages")){sends.push(JSON.parse(options.body));return new Response(JSON.stringify({state:"Pending"}),{status:202});}
  throw new Error("Unexpected network");
};
async function rec(coll,item){
  await store.commit([{coll:"records",id:coll+"__"+item.id,fields:{coll,clinic:item.clinic||item.id,patient:coll==="patients"?item.id:item.patient||"",data:JSON.stringify(item)}}]);
}
const clinic={id:"clinicA",scheduling:{timezone:"America/Chicago"},access:{status:"Active"}};
const cB={id:"clinicB",scheduling:{timezone:"America/Chicago"},access:{status:"Active"}};
const p={id:"pA",clinic:"clinicA",name:"Fictional patient",phone:"(615) 555-0100",intakes:[],portalAccess:{status:"Enabled"}};
const pB={id:"pB",clinic:"clinicB",name:"Other",phone:"+16155550101"};
// use an always-upcoming local appointment, 23h 45min away (stable due window).
const local=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Chicago",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(Date.now()+23.75*3600000));
const parts=Object.fromEntries(local.map(({type,value})=>[type,value]));
const a={id:"aA",patient:p.id,clinic:"clinicA",date:parts.year+"-"+parts.month+"-"+parts.day,time:parts.hour+":"+parts.minute,status:"Scheduled"};
await rec("clinics",clinic);await rec("clinics",cB);await rec("patients",p);await rec("patients",pB);await rec("appointments",a);
await rec("signRequests",{id:"sA",patient:p.id,clinic:"clinicA",status:"Pending"});
const get=(who,path,extra={})=>smsApi(who,path,"GET",new URLSearchParams({clinic:"clinicA",...extra}),null);
const post=(who,path,data={})=>smsApi(who,path,"POST",new URLSearchParams(),{clinic:"clinicA",...data});
const set=(mode,extra={})=>post(admin,"settings",{mode,hours24:true,hours2:false,forms:false,acknowledged:true,...extra});
const send=(who=staff,kind="appointment",extra={})=>post(who,"send",{patient:p.id,appointment:a.id,kind,...extra});
function signed(event,payload={}) {
  const raw=Buffer.from(JSON.stringify({id:"event-"+event.replace(":","-"),deviceId:"fake-device-A",event,payload}));
  const ts=String(Math.floor(Date.now()/1000));
  return {raw,headers:{"x-timestamp":ts,"x-signature":crypto.createHmac("sha256","test-signing-secret-123").update(raw).update(ts).digest("hex")}};
}

test("phone parsing and DST-safe clinic timezone conversion",()=>{
  assert.equal(normalizePhone("615-555-0100"),"+16155550100");
  assert.equal(normalizePhone("email@example.com"),"");
  assert.equal(appointmentInstant({date:"2026-12-20",time:"10:00"},"America/Chicago"),Date.parse("2026-12-20T16:00:00Z"));
  assert.ok(Number.isNaN(appointmentInstant({date:"2026-03-08",time:"02:30"},"America/Chicago")));
  assert.ok(Number.isNaN(appointmentInstant({date:"2026-11-01",time:"01:30"},"America/Chicago")));
  assert.match(appointmentText(a),/Reply STOP/);
  assert.ok(!appointmentText(a).includes(p.name));
});
test("default disabled; staff can read but cannot activate; patients and other clinics denied",async()=>{
  assert.equal((await get(staff,"settings")).config.mode,"disabled");
  await assert.rejects(get(outsider,"settings"),{status:403});
  await assert.rejects(get(patient,"log"),{status:403});
  await assert.rejects(post(staff,"settings",{mode:"test",hours24:true,hours2:false,forms:false}),{status:403});
  await assert.rejects(post(admin,"settings",{clinic:"clinicB",mode:"live",hours24:true,hours2:false,forms:false,acknowledged:true}),{status:400});
  assert.equal((await send()).status,"Disabled");
  await assert.rejects(post(staff,"consent",{patient:p.id,enabled:true}),{status:400});
  await assert.rejects(post(staff,"consent",{patient:pB.id,enabled:true,confirmed:true}),{status:404});
  await assert.rejects(set("live",{acknowledged:false}),{status:400});
});
test("test mode simulates, opt-in required, and concurrent sweeps reserve only once",async()=>{
  await set("test");
  assert.equal((await send()).status,"No SMS consent");
  assert.equal((await post(staff,"consent",{patient:p.id,enabled:true,confirmed:true})).enabled,true);
  const [r1,r2]=await Promise.all([sweepSms(),sweepSms()]);
  assert.equal(r1.simulated+r2.simulated,1);
  assert.equal(sends.length,0);
  assert.equal((await send()).status,"Simulated");
  assert.equal((await send()).status,"Already queued");
  assert.equal((await get(staff,"patients",{patient:p.id})).formsDue,true);
  assert.equal((await send(staff,"forms")).status,"Simulated");
});
test("live mode mock device verification and delivery; duplicate manual send prevented",async()=>{
  await set("live");
  assert.equal((await post(admin,"connection")).reachable,true);
  const [x,y]=await Promise.all([send(),send()]);
  assert.deepEqual(new Set([x.status,y.status]),new Set(["Accepted by gateway","Already queued"]));
  assert.equal(sends.length,1);
  assert.equal(sends[0].deviceId,"fake-device-A");
  assert.deepEqual(sends[0].phoneNumbers,["+16155550100"]);
  assert.ok(!sends[0].textMessage.text.includes("Fictional"));
  assert.ok(sends[0].ttl<=900);
  assert.match(calls.at(-1).options.headers.Authorization,/^Basic /);
  assert.equal(calls.at(-1).options.redirect,"error");
  const event=signed("sms:delivered",{messageId:sends[0].id});
  await smsWebhook("clinicA",event.headers,event.raw);
  const log=await get(staff,"log");
  assert.equal(log.entries.find(e=>e.id===sends[0].id).status,"Delivered");
});
test("signed replies deduplicate; STOP blocks further delivery; invalid signatures rejected",async()=>{
  const event=signed("sms:received",{messageId:"incoming1",sender:"6155550100",message:"Thanks"});
  await assert.rejects(smsWebhook("clinicA",{...event.headers,"x-signature":"bad"},event.raw),{status:403});
  await smsWebhook("clinicA",event.headers,event.raw);await smsWebhook("clinicA",event.headers,event.raw);
  assert.equal((await get(staff,"log")).entries.filter(x=>x.direction==="in").length,1);
  const stop=signed("sms:received",{messageId:"incoming2",sender:"6155550100",message:"STOP"});
  await smsWebhook("clinicA",stop.headers,stop.raw);
  assert.equal((await get(staff,"patients",{patient:p.id})).consent.enabled,false);
  assert.equal((await send(staff,"forms")).status,"No SMS consent");
  assert.equal(sends.length,1);
});
test("changed phone, shared numbers, cancelled visits, suspended clinics, cron key",async()=>{
  await rec("patients",{...p,phone:"+16155550102"});
  assert.equal((await get(staff,"patients",{patient:p.id})).consent.enabled,false);
  await post(staff,"consent",{patient:p.id,enabled:true,confirmed:true});
  await rec("patients",{id:"pShared",clinic:"clinicA",phone:"+16155550102"});
  assert.equal((await send(staff,"forms")).status,"Shared phone — review manually");
  await rec("appointments",{...a,status:"Cancelled"});
  await assert.rejects(send(),{status:400});
  await rec("clinics",{...clinic,access:{status:"Suspended"}});
  await assert.rejects(get(staff,"settings"),{status:403});
  assert.equal(cronAllowed({headers:{"x-cron-key":"bad"}}),false);
  assert.equal(cronAllowed({headers:{"x-cron-key":"test-key"}}),true);
  assert.equal(sends.length,1);
});
