import {test} from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {once} from "node:events";
import {randomUUID} from "node:crypto";
const owner="portal-owner@example.invalid",patient="portal-patient@example.invalid",other="portal-other@example.invalid",front="portal-front@example.invalid";
const auth=email=>({Authorization:"Bearer mock:"+email,"Content-Type":"application/json"});
const request=(base,path,email,body)=>fetch(base+path,{headers:auth(email),...(body?{method:"POST",body:JSON.stringify(body)}:{})});
const ok=async(r,status=200)=>{assert.equal(r.status,status,await r.clone().text());return r.json();};
async function local(t){
  const srv=createServer();srv.listen(0,"127.0.0.1");await once(srv,"listening");const port=srv.address().port;await new Promise(r=>srv.close(r));
  const base="http://127.0.0.1:"+port,child=spawn(process.execPath,["server.mjs"],{env:{...process.env,PORT:String(port),OWNER_EMAIL:owner,EDGE_STORE:"memory",EDGE_AUTH:"mock",EDGE_SMS:"mock"},stdio:["ignore","pipe","pipe"]});
  let error="";child.stderr.on("data",b=>error+=b);child.stdout.on("data",()=>{});t.after(()=>child.kill());
  for(let i=0;i<100;i++){try{if((await fetch(base+"/health")).ok)return base;}catch{}if(child.exitCode!==null)break;await new Promise(r=>setTimeout(r,40));}
  throw Error("Fixture startup: "+error);
}
test("real portal session, dedicated responses, writes, bookings and server disclosure audits are scoped",async t=>{
  const base=await local(t),db=(await ok(await request(base,"/api/session",owner))).db,c=db.clinics[0],clinic=c.id,pid="portal-p1",pid2="portal-p2";
  const date=new Date(Date.now()+2*864e5).toISOString().slice(0,10),hours=Array.from({length:7},()=>({open:true,periods:[{start:"08:00",end:"17:00"}]}));
  const p={id:pid,clinic,name:"Fictional Portal",dob:"1980-01-01",email:patient,portalAccess:{status:"Enabled"},portalVisibility:{overrides:{medications:"hide",diagnoses:"hide"}},dx:[["I10","DO_NOT_DISCLOSE_DX"]],allergies:"DO_NOT_DISCLOSE_ALLERGY",medications:[{id:"med1",name:"DO_NOT_DISCLOSE_MED",status:"Active"}],clinicalHistory:{reason:"PRIVATE_HISTORY"},docs:[{id:"doc",category:"Medical Records",data:"PRIVATE_DOCUMENT"}],intakes:[],screenings:[],privateUnknown:"PRIVATE_UNKNOWN"};
  const own=(coll,item)=>({coll,item:{clinic,patient:pid,...item}});
  const rows=[{coll:"clinics",item:{...c,specialty:"Primary care",scheduling:{...c.scheduling,online:true,timezone:"America/Chicago",lead:0,horizon:60,hours,providers:[{name:"Fictional Provider",active:true,days:[0,1,2,3,4,5,6]}],types:[{id:"fu",name:"Follow-up",duration:30,active:true,online:true,modes:["In person"],screeners:["phq2"]}]}}},{coll:"patients",item:p},{coll:"patients",item:{id:pid2,clinic,name:"FOREIGN_PATIENT",email:other,dob:"1981-01-01",portalAccess:{status:"Enabled"}}},{coll:"staff",item:{id:"front1",clinic,name:"Front Desk",role:"Front desk",access:{status:"Active"}}},
    own("notes",{id:"signed",status:"Signed",signedBody:{body:"PRIVATE_SOAP"},s:"PRIVATE_SOAP"}),own("notes",{id:"draft",status:"Draft",s:"PRIVATE_DRAFT"}),own("notes",{id:"masked",status:"Signed",masked:{reason:"PRIVATE_MASK"}}),
    own("portalSummaries",{id:"released",note:"signed",active:true,text:"PUBLIC_SUMMARY",history:[{text:"PRIVATE_OLD_SUMMARY"}]}),own("portalSummaries",{id:"withdrawn",note:"draft",active:false,text:"PRIVATE_WITHDRAWN"}),own("portalSummaries",{id:"masked-release",note:"masked",active:true,text:"PRIVATE_MASKED_SUMMARY"}),
    own("orders",{id:"order",test:"Fictional test",results:[{id:"r1",reported:date,report:"PUBLIC_RESULT",release:{at:new Date().toISOString(),comment:"Visible",history:"PRIVATE_RELEASE_HISTORY"}},{id:"r2",report:"PRIVATE_UNRELEASED"}]}),
    own("appointments",{id:"screen-appt",date,time:"09:00",provider:"Fictional Provider",typeId:"fu",type:"Follow-up",duration:30,mode:"In person",status:"Scheduled",screeners:["phq2"],internalNotes:"PRIVATE_APPOINTMENT"}),
    {coll:"appointments",item:{id:"foreign-appt",clinic,patient:pid2,date,time:"11:00",provider:"Fictional Provider",typeId:"fu",type:"Follow-up",duration:30,mode:"In person",status:"Scheduled",reason:"PRIVATE_FOREIGN_REASON"}},
    own("patientCharges",{id:"charge",amount:5000,kind:"Visit"}),own("patientPayments",{id:"payment",charge:"charge",amount:2500}),own("recordReleases",{id:"rr",packet:{note:"PRIVATE_RELEASE"}})];
  await ok(await request(base,"/api/records",owner,{upserts:rows}));
  for(const [kind,email,id]of [["patient",patient,pid],["patient",other,pid2],["staff",front,"front1"]])await ok(await request(base,"/api/invite",owner,{kind,email,recordId:id}));
  const session=await ok(await request(base,"/api/session",patient)),raw=JSON.stringify(session);
  assert.match(raw,/PUBLIC_SUMMARY/);assert.match(raw,/PUBLIC_RESULT/);
  assert.doesNotMatch(raw,/PRIVATE_|DO_NOT_DISCLOSE_|FOREIGN_PATIENT|foreign-appt/);
  assert.equal(session.db.notes.length,1);assert.equal(session.db.orders[0].results.length,1);
  assert.equal(session.db.patients[0].medications,undefined);assert.equal(session.db.patientPayments.length,0);
  assert.ok(session.db.clinics[0].portalBusy.some(a=>a.time==="11:00"));assert.ok(session.db.clinics[0].portalBusy.every(a=>!a.patient&&!a.id));
  // Client attempting a forged chart rewrite cannot modify controls, other clinical fields or billing.
  const write=async(coll,item,status=200,email=patient)=>ok(await request(base,"/api/records",email,{upserts:[{coll,item}]}),status);
  await write("patients",{...session.db.patients[0],portalAccess:{status:"Enabled"},portalVisibility:{overrides:{medications:"allow"}},medicalHistory:"FORGED",medications:[{id:"forged",name:"FORGED"}],clinicalHistory:{reason:"FORGED"}});
  let latest=(await ok(await request(base,"/api/session",owner))).db.patients.find(x=>x.id===pid);
  assert.deepEqual(latest.portalVisibility,p.portalVisibility);assert.deepEqual(latest.medications,p.medications);assert.deepEqual(latest.clinicalHistory,p.clinicalHistory);assert.equal(latest.medicalHistory,undefined);
  await write("patientPayments",{id:"fraud",clinic,patient:pid,amount:99999},403);
  await write("recordReleases",{id:"rr",clinic,patient:pid,packet:{note:"FORGED"}},403);
  await write("patients",{id:pid2,clinic,name:"FORGED"},403);
  await write("appointments",{id:"screen-appt",clinic,patient:pid,status:"Completed"},403);
  const booking={id:"booking1",clinic,patient:pid,date,time:"11:00",provider:"Fictional Provider",mode:"In person",typeId:"fu",duration:1,status:"Completed",reason:"FORGED"};
  await write("appointments",booking,409);
  const reserved=await write("appointments",{...booking,time:"11:30"});
  assert.equal(reserved.portalAppointments[0].item.duration,30);assert.equal(reserved.portalAppointments[0].item.status,"Scheduled");assert.equal(reserved.portalAppointments[0].item.reason,"Online booking");
  await write("appointments",{...booking,id:"booking2",time:"11:30"},409);
  await write("threads",{id:"thread1",clinic,patient:pid,team:"Front desk",category:"Scheduling question",subject:"Question",status:"Closed",events:[{text:"FORGED"}],messages:[{id:randomUUID(),side:"Staff",by:"staff",body:"FORGED"}]},400);
  const thread={id:"thread1",clinic,patient:pid,team:"Front desk",category:"Scheduling question",subject:"Question",status:"Closed",events:[{text:"FORGED"}],messages:[{id:randomUUID(),side:"Patient",by:"fake staff",body:"A valid question"}]};
  await write("threads",thread);
  await write("threads",{...thread,messages:[...thread.messages,{id:randomUUID(),side:"Patient",body:"Follow-up"}]});
  const pp=(await ok(await request(base,"/api/session",owner))).db,storedThread=pp.threads.find(x=>x.id==="thread1");assert.equal(storedThread.status,"Awaiting staff");assert.equal(storedThread.messages.length,2);assert.ok(storedThread.messages.every(x=>x.by===p.name&&x.side==="Patient"));assert.equal(storedThread.events.length,0);
  // Only a current assigned instrument and raw answers can add a patient response; score is server-derived.
  const r={id:"screen1",kind:"phq2",patient:pid,appointment:"screen-appt",source:"Patient self-report",score:99,review:{note:"FORGED"},portalResponse:{q0:"1",q1:"2"}};
  await write("patients",{...session.db.patients[0],screenings:[r]});
  latest=(await ok(await request(base,"/api/session",owner))).db.patients.find(x=>x.id===pid);
  assert.equal(latest.screenings[0].score,3);assert.equal(latest.screenings[0].review,null);
  await write("patients",{...session.db.patients[0],screenings:[{...r,id:"screen2"}]},403);
  // Portal pharmacy response is projected too.
  const res=await ok(await request(base,"/api/pharmacy/preferred",patient,{patient:pid,pharmacy:null}));
  assert.doesNotMatch(JSON.stringify(res),/PRIVATE_|DO_NOT_DISCLOSE_/);
  const audit=await ok(await request(base,"/api/privacy-audit?clinic="+clinic,owner));assert.ok(audit.events.some(x=>x.action==="workspace-disclosed"&&x.kind==="patient"&&x.patient===pid));assert.doesNotMatch(JSON.stringify(audit),/PRIVATE_|DO_NOT_DISCLOSE_|PUBLIC_SUMMARY/);
  await ok(await request(base,"/api/privacy-audit",patient),403);
  // Visibility changes on server before the next session read.
  await write("patients",{...latest,portalVisibility:{overrides:{...p.portalVisibility,summaries:"hide",results:"hide"}}},200,owner);
  assert.doesNotMatch(JSON.stringify(await ok(await request(base,"/api/session",patient))),/PUBLIC_SUMMARY|PUBLIC_RESULT/);
});
