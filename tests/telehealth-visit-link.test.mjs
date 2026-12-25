import {test} from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {store}=await import("../lib/store.mjs");
const {telehealthApi}=await import("../lib/telehealth.mjs");
const {issueVisitLink,checkVisitLink,telehealthLink,vitalsViaVisit}=await import("../lib/api.mjs");
const clinic={id:"vl-clinic",name:"Fictional Video Clinic",scheduling:{timezone:"America/Chicago"}};
const staff={id:"vs1",clinic:clinic.id,role:"Clinician",name:"Fictional Clinician"};
// No portal account: the visit link must work without one.
const pat={id:"vp1",clinic:clinic.id,name:"Fictional Patient",dob:"1980-02-03",email:"",phone:""};
const other={id:"vp2",clinic:clinic.id,name:"Other Fictional",dob:"1980-02-03"};
const appt={id:"va1",clinic:clinic.id,patient:pat.id,provider:staff.name,date:"2026-12-20",time:"10:00",duration:30,mode:"Telehealth",status:"Scheduled"};
const row=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,clinic:coll==="clinics"?item.id:item.clinic,patient:coll==="patients"?item.id:item.patient||"",data:JSON.stringify(item)}});
await store.commit([row("clinics",clinic),row("staff",staff),row("patients",pat),row("patients",other),row("appointments",appt),row("appointments",{...appt,id:"va2",patient:other.id})]);
const env={EDGE_TELEHEALTH_PILOT:"true",EDGE_TELEHEALTH_TEST_CLINICS:clinic.id,EDGE_TELEHEALTH_TEST_PATIENTS:"*",EDGE_LIVEKIT_URL:"wss://video.example.invalid",EDGE_LIVEKIT_KEY:"fictional-key",EDGE_LIVEKIT_SECRET:"fictional-secret-for-tests-only-123456"};
const now=Date.parse("2026-12-20T16:00:00Z");
const fetch=async(url,req)=>({ok:true,json:async()=>({name:JSON.parse(req.body).name})});
const opts={env,now,sdkAvailable:true,fetch};
const provider={uid:"prov",kind:"staff",role:"Clinician",recordId:staff.id,clinic:clinic.id};
const makeLink=async id=>(await issueVisitLink({id,clinic:clinic.id,patient:id==="va1"?pat.id:other.id},provider)).token;
test("staff link works without a portal account, needs DOB, and only for its appointment",async()=>{
  const token=await makeLink("va1");
  assert.ok(token&&token.length>=24);
  await assert.rejects(checkVisitLink({link:token,dob:"1999-01-01"},"1.1.1.1"),{status:403});
  const v=await checkVisitLink({link:token,dob:pat.dob},"1.1.1.2");
  assert.equal(v.appointment,"va1");assert.equal(v.me.recordId,pat.id);assert.equal(v.me.viaVisitLink,true);
  await telehealthApi(provider,"POST","start",{appointment:"va1",confirm:true},opts);
  await assert.rejects(telehealthApi(v.me,"POST","join",{appointment:"va1",confirm:false},opts),{status:400});
  const joined=await telehealthApi(v.me,"POST","join",{appointment:"va1",confirm:true},opts);
  assert.equal(joined.role,"patient");
  // The same identity cannot reach another patient's appointment.
  await assert.rejects(telehealthApi(v.me,"POST","join",{appointment:"va2",confirm:true},opts),e=>[403,404].includes(e.status));
  // Outside the visit window the link gives no video.
  await assert.rejects(telehealthApi(v.me,"POST","join",{appointment:"va1",confirm:true},{...opts,now:Date.parse("2026-12-21T16:00:00Z")}),{status:403});
});
test("bad tokens fail and repeated wrong DOB locks the link",async()=>{
  await assert.rejects(checkVisitLink({link:"short",dob:pat.dob},"2.2.2.2"),{status:404});
  await assert.rejects(checkVisitLink({link:"A".repeat(32),dob:pat.dob},"2.2.2.3"),{status:404});
  const token=await makeLink("va1");
  for(let i=0;i<5;i++)await assert.rejects(checkVisitLink({link:token,dob:"2000-01-01"},"3.3.3."+i),{status:403});
  await assert.rejects(checkVisitLink({link:token,dob:pat.dob},"3.3.3.9"),{status:423});
});
test("a link that reaches no one is withdrawn",async()=>{
  const before=new Set((await store.query("telehealthVisitLinks",[["appointment","va1"]])).map(x=>x.createdAt+x.expiresAt));
  await assert.rejects(telehealthLink(provider,{appointment:"va1",via:"email"}),{status:400});
  const added=(await store.query("telehealthVisitLinks",[["appointment","va1"]])).filter(x=>!before.has(x.createdAt+x.expiresAt));
  assert.equal(added.length,1);assert.equal(added[0].revoked,"unsent");
});
test("valid long-visit checks do not exhaust public form or DOB attempts; incorrect DOB is still locked",async()=>{
 const token=await makeLink("va1"),ip="10.11.12.13";
 for(let i=0;i<75;i++){
  const result=await checkVisitLink({link:token,dob:pat.dob},ip,i%2?"check":"status");
  assert.equal(result.appointment,"va1");
 }
 assert.equal((await checkVisitLink({link:token,dob:pat.dob},ip,"join")).appointment,"va1");
 const bad=await makeLink("va2");
 for(let i=0;i<5;i++)await assert.rejects(checkVisitLink({link:bad,dob:"1900-01-01"},ip,"check"),{status:403});
 await assert.rejects(checkVisitLink({link:bad,dob:other.dob},ip,"status"),{status:423});
});
test("insured patients can send an insurance card photo from the visit link; self-pay patients are not asked",async()=>{
 const {insuranceCardViaVisit,insuredPatient}=await import("../lib/api.mjs");
 assert.equal(insuredPatient({ins:"Self pay"}),false);
 assert.equal(insuredPatient({ins:"Not documented"}),false);
 assert.equal(insuredPatient({ins:"Fictional Health Plan"}),true);
 assert.equal(insuredPatient({ins:"Not documented",registration:{primary:{coverage:"Insurance",payer:"X"}}}),true);
 let v=await checkVisitLink({link:await makeLink("va1"),dob:pat.dob},"20.0.0.1");
 assert.equal(v.insuranceCard,null);
 await assert.rejects(insuranceCardViaVisit(v.link,"data:image/jpeg;base64,/9j/AAAA"),{status:400});
 await store.commit([row("patients",{...pat,ins:"Fictional Health Plan"})]);
 v=await checkVisitLink({link:await makeLink("va1"),dob:pat.dob},"20.0.0.2");
 assert.deepEqual(v.insuranceCard,{ask:true,onFile:false});
 await assert.rejects(insuranceCardViaVisit(v.link,"data:image/png;base64,iVBORw0K"),{status:400});
 assert.deepEqual(await insuranceCardViaVisit(v.link,"data:image/jpeg;base64,/9j/4AAQSkZJRg=="),{saved:true});
 const saved=JSON.parse((await store.get("records","patients__"+pat.id)).data);
 const d=saved.docs.find(x=>x.category==="Insurance Card");
 assert.ok(d);assert.equal(d.uploadedVia,"Telehealth visit link");
 await assert.rejects(insuranceCardViaVisit(v.link,"data:image/jpeg;base64,/9j/4AAQSkZJRg=="),{status:429});
 v=await checkVisitLink({link:await makeLink("va1"),dob:pat.dob},"20.0.0.3");
 assert.deepEqual(v.insuranceCard,{ask:true,onFile:true});
});

test("patients enter weight, blood pressure and pulse from the visit link before joining",async()=>{
  const token=await makeLink("va1");
  const v=await checkVisitLink({link:token,dob:pat.dob},"5.5.5.1");
  assert.deepEqual(v.vitals,{ask:true,received:null});
  await assert.rejects(vitalsViaVisit(v.link,v.appointment,{}),{status:400});
  await assert.rejects(vitalsViaVisit(v.link,v.appointment,{sbp:"120"}),{status:400});
  await assert.rejects(vitalsViaVisit(v.link,v.appointment,{weight:"9999"}),{status:400});
  await assert.rejects(vitalsViaVisit(v.link,v.appointment,{sbp:"70",dbp:"90"}),{status:400});
  const r=await vitalsViaVisit(v.link,v.appointment,{weight:"201.4",sbp:"128",dbp:"82",pulse:"76",when:"now"});
  assert.deepEqual(r.values,{weight:201.4,sbp:128,dbp:82,pulse:76});
  const saved=JSON.parse((await store.get("records","patients__"+pat.id)).data).vitalsLog.at(-1);
  assert.equal(saved.source,"Patient reported");assert.equal(saved.appointment,"va1");assert.match(saved.context,/before the telehealth visit/);
  const again=await checkVisitLink({link:token,dob:pat.dob},"5.5.5.2");
  assert.deepEqual(again.vitals.received.values,{weight:201.4,sbp:128,dbp:82,pulse:76});
});
