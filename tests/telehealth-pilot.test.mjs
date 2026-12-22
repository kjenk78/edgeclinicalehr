import {test} from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {readFileSync} from "node:fs";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {store}=await import("../lib/store.mjs");
const {telehealthApi,pilotConfig}=await import("../lib/telehealth.mjs");
const {loadDb,saveRecords}=await import("../lib/api.mjs");
const clinic={id:"test-clinic",name:"Fictional Clinic",scheduling:{timezone:"America/Chicago"}};
const staff={id:"fictional-staff-record",clinic:clinic.id,role:"Clinician",name:"Fictional Clinician"};
const pat={id:"fictional-patient-record",clinic:clinic.id,name:"Fictional Patient",portalAccess:{status:"Enabled"}};
const appt={id:"fictional-appointment-reference",clinic:clinic.id,patient:pat.id,provider:staff.name,date:"2026-12-20",time:"10:00",duration:30,mode:"Telehealth",status:"Scheduled"};
const now=Date.parse("2026-12-20T16:00:00Z");
const provider={uid:"test-provider",kind:"staff",role:"Clinician",recordId:staff.id,clinic:clinic.id};
const patient={uid:"test-patient",kind:"patient",role:"Patient",recordId:pat.id,clinic:clinic.id};
const admin={uid:"admin",kind:"admin",role:"Administrator",recordId:"",clinic:""};
const env={EDGE_TELEHEALTH_PILOT:"true",EDGE_TELEHEALTH_TEST_CLINICS:clinic.id,EDGE_TELEHEALTH_TEST_PATIENTS:pat.id,EDGE_LIVEKIT_URL:"wss://video.example.invalid",EDGE_LIVEKIT_KEY:"fictional-key",EDGE_LIVEKIT_SECRET:"fictional-secret-for-tests-only-123456"};
const row=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,clinic:coll==="clinics"?item.id:item.clinic,patient:coll==="patients"?item.id:item.patient||"",data:JSON.stringify(item)}});
await store.commit([row("clinics",clinic),row("staff",staff),row("patients",pat),row("appointments",appt),row("appointments",{...appt,id:"in-person",mode:"In person"}),row("appointments",{...appt,id:"cancelled",status:"Cancelled"}),row("appointments",{...appt,id:"future",date:"2026-12-21"}),row("appointments",{...appt,id:"other-patient",patient:"p2"}),row("patients",{...pat,id:"p2"}),row("clinics",{id:"other-clinic"})]);
const calls=[];
function payload(tok){return JSON.parse(Buffer.from(tok.split(".")[1],"base64url").toString())}
function verify(tok){
  const [h,p,s]=tok.split(".");
  assert.equal(s,crypto.createHmac("sha256",env.EDGE_LIVEKIT_SECRET).update(h+"."+p).digest("base64url"));
  return payload(tok);
}
const fetch=async (url,req)=>{
  const auth=verify(req.headers.Authorization.slice(7));
  assert.equal(auth.video.roomCreate,true);assert.equal(auth.video.roomJoin,undefined);
  assert.equal(req.redirect,"error");
  const b=JSON.parse(req.body);
  calls.push({url,b});
  return {ok:true,json:async()=>({name:b.name||b.room})};
};
const opts={env,now,sdkAvailable:true,fetch};
const api=(me,action,body={appointment:"fictional-appointment-reference",confirm:true},overrides={})=>telehealthApi(me,"POST",action,body,{...opts,...overrides});

test("pilot disabled without explicit flag, SDK, allowlists, wss and adequately long secret",async()=>{
  for(const [e,sdk] of [[{},true],[env,false],[{...env,EDGE_LIVEKIT_URL:"http://example.invalid"},true],[{...env,EDGE_TELEHEALTH_TEST_PATIENTS:""},true],[{...env,EDGE_LIVEKIT_SECRET:"short"},true],[{...env,EDGE_LIVEKIT_URL:"wss://video.example.invalid/other"},true]])assert.equal(pilotConfig(e,sdk),null);
  await assert.rejects(api(provider,"start",undefined,{env:{}}),{status:503});
  await assert.rejects(api(null,"start"),{status:401});
  assert.equal(calls.length,0);
});
test("access is appointment, clinic, provider, test patient, date, role and status scoped",async()=>{
  for(const me of [admin,{...provider,recordId:"s9"},{...provider,role:"Nurse"},{...provider,clinic:"other-clinic"},{...patient,recordId:"p2"}])
    await assert.rejects(api(me,"start"),e=>[403,404].includes(e.status));
  for(const id of ["in-person","cancelled","future","other-patient","nonexistent"])await assert.rejects(api(provider,"start",{appointment:id,confirm:true}),e=>[403,404].includes(e.status));
  await assert.rejects(api(provider,"start",{appointment:"fictional-appointment-reference",confirm:true,room:"attacker"}),{status:400});
  await assert.rejects(api(provider,"start",{appointment:"fictional-appointment-reference",confirm:false}),{status:400});
  await assert.rejects(api(patient,"start"),{status:403});
  await assert.rejects(api(patient,"join"),{status:409});
  await assert.rejects(api(provider,"start",undefined,{now:Date.parse("2026-12-20T14:00:00Z")}),{status:403});
  assert.equal(calls.length,0);
});
test("suspended and ambiguous staff or hidden/disabled patient portal deny access",async()=>{
  await store.commit([row("staff",{...staff,access:{status:"Suspended"}})]);
  await assert.rejects(api(provider,"start"),{status:403});
  await store.commit([row("staff",staff),row("staff",{...staff,id:"duplicate"})]);
  await assert.rejects(api(provider,"start"),{status:403});
  await store.commit([{coll:"records",id:"staff__duplicate",delete:true},row("patients",{...pat,portalAccess:{status:"Disabled"}})]);
  await assert.rejects(api(provider,"start"),{status:403});
  await store.commit([row("patients",{...pat,portalVisibility:{overrides:{appointments:"hide"}}})]);
  await assert.rejects(api(provider,"start"),{status:403});
  await store.commit([row("patients",pat),row("clinics",{...clinic,access:{status:"Suspended"}})]);
  await assert.rejects(api(provider,"start"),{status:403});
  await store.commit([row("clinics",clinic)]);
});
test("clinician opens one two-person room, patient admitted only after start, short least-privilege opaque tokens",async()=>{
  const waiting=await api(patient,"status");assert.equal(waiting.status,"waiting");
  let result=await api(provider,"start"),p=await api(patient,"join");
  const d=verify(result.token),e=verify(p.token);
  assert.equal(d.exp-d.nbf,65);
  assert.equal(d.video.room,e.video.room);assert.notEqual(d.sub,e.sub);
  assert.equal(d.video.roomJoin,true);assert.equal(d.video.roomCreate,undefined);assert.equal(d.video.roomAdmin,undefined);assert.equal(d.video.canPublishData,false);
  assert.deepEqual(d.video.canPublishSources,["camera","microphone"]);
  assert.ok(/^edge-[a-f0-9-]+$/.test(d.video.room));
  // Use distinctive fictional identifiers, never short hexadecimal substrings such as
  // "a1": a random UUID can legitimately contain them without exposing an EHR ID.
  // Validate BOTH client tokens against an exact claim allowlist, UUID format,
  // privilege values and all private fixture identifiers.
  const uuid="[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
  for(const [claims,role] of [[d,"clinician"],[e,"patient"]]){
    assert.match(claims.sub,new RegExp("^"+role+"-"+uuid+"$"));
    assert.match(claims.video.room,new RegExp("^edge-"+uuid+"$"));
    assert.deepEqual(claims,{
      iss:env.EDGE_LIVEKIT_KEY,sub:claims.sub,nbf:Math.floor(now/1000)-5,exp:Math.floor(now/1000)+60,
      video:{room:claims.video.room,roomJoin:true,canPublish:true,canSubscribe:true,canPublishData:false,canPublishSources:["camera","microphone"]}
    });
    for(const value of [provider.uid,patient.uid,clinic.id,staff.id,pat.id,staff.name,pat.name,appt.id,env.EDGE_LIVEKIT_SECRET])
      assert.ok(!JSON.stringify(claims).includes(value),"Client token contains a private fixture identifier");
  }
  assert.equal(calls[0].b.max_participants,2);assert.equal(calls.length,1);
  await api(provider,"start");assert.equal(calls.length,1);
  assert.equal((await api(patient,"check")).status,"ready");
  await assert.rejects(api(patient,"end"),{status:403});
  const db=await loadDb(patient);assert.ok(!Object.hasOwn(db,"telehealthPilotRooms"));
  await assert.rejects(saveRecords(admin,{upserts:[{coll:"telehealthPilotRooms",item:{id:"fake"}}]}),{status:400});
  assert.equal((await api(provider,"end")).status,"closed");
  assert.match(calls[1].url,/DeleteRoom$/);
  await assert.rejects(api(patient,"join"),{status:409});
  await assert.rejects(api(patient,"check"),{status:403});
  await assert.rejects(api(provider,"start"),{status:409});
});
test("failed room creation cannot mint client tokens",async()=>{
  const id="broken";await store.commit([row("appointments",{...appt,id})]);
  const badFetch=async()=>({ok:false,json:async()=>({})});
  await assert.rejects(api(provider,"start",{appointment:id,confirm:true},{fetch:badFetch}),{status:503});
  await assert.rejects(api(patient,"join",{appointment:id,confirm:true}),{status:409});
});
test("closing or rescheduling denies new grants and checks; room records do not contain credentials",async()=>{
  const id="rescheduled";
  await store.commit([row("appointments",{...appt,id})]);
  await api(provider,"start",{appointment:id,confirm:true});
  await store.commit([row("appointments",{...appt,id,status:"Cancelled"})]);
  await assert.rejects(api(patient,"check",{appointment:id,confirm:true}),{status:404});
  for(const r of await store.query("telehealthPilotRooms")){
    assert.ok(!JSON.stringify(r).includes(env.EDGE_LIVEKIT_SECRET));
    assert.ok(!Object.hasOwn(r,"token"));
  }
});
test("UI loads own-origin SDK, only advertises pilot for eligible signed-in sessions",()=>{
  const html=readFileSync(new URL("../dist/workspace.html",import.meta.url),"utf8");
  const app=readFileSync(new URL("../dist/edge-telehealth.js",import.meta.url),"utf8");
  assert.match(html,/EDGE_REAL\?\.telehealthPilot/);
  assert.match(html,/id="edgeLiveVideoHost"/);
  assert.match(app,/s.src="\/vendor\/livekit-client.umd.js"/);
  assert.doesNotMatch(app,/localStorage|sessionStorage|https:\/\//);
  assert.match(app,/pagehide/);
});
