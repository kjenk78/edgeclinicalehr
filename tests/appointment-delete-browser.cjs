// Delete appointment, at the bottom of Edit appointment. Made-up people. Run: node tests/appointment-delete-browser.cjs
const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"dl-owner@example.invalid",PORT:"18954"});const base="http://127.0.0.1:18954";
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),c=(await loadDb({kind:"admin",uid:"o"})).clinics[0],clinic=c.id,day=new Date().toLocaleDateString("en-CA",{timeZone:"America/Chicago"});
 const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic,patient:coll==="patients"?x.id:x.patient||"",data:JSON.stringify({clinic,...x})}});
 const staff=(id,name,role)=>[rec("staff",{id,name,role,email:id+"@example.invalid",access:{status:"Active",grants:[],history:[]}}),{coll:"invites",id:encodeURIComponent(id+"@example.invalid"),fields:{kind:"staff",role,clinic,recordId:id}}];
 const appt=(id,patient,time,status)=>rec("appointments",{id,patient,date:day,time,type:"Follow-up",mode:"In person",status,provider:"Fictional Provider",duration:30,reason:"Sample"}),pt=(id,name)=>rec("patients",{id,name,dob:"1990-01-02",ins:"Self pay",status:"Active",dx:[],medications:[]});
 c.scheduling.providers=[{id:"fp",name:"Fictional Provider",active:true,days:[0,1,2,3,4,5,6]}];
 await store.commit([rec("clinics",c),...staff("doc1","Fictional Provider","Clinician"),...staff("desk1","Fictional Desk","Front desk"),pt("p1","Sample Open"),pt("p2","Sample Done"),appt("a1","p1","09:00","Scheduled"),appt("a2","p2","10:00","Completed")]);
 await import("../server.mjs");for(let i=0;i<40;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]}),errors=[];
 const as=async email=>{const p=await (await browser.newContext({viewport:{width:1280,height:1150}})).newPage();p.on("pageerror",e=>errors.push(e.message));await p.addInitScript(e=>window===window.top&&sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e,refreshToken:"",exp:Date.now()+3600000})),email);await p.goto(base+"/app");await p.waitForFunction(()=>typeof window.db_ref==="function");await p.evaluate(c=>{clinicId=c;nav("schedule")},clinic);return p};
 const shot=async(p,n)=>{if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+"/"+n+".png"})},m=p=>p.locator("#modal-root .modal"),edit=async(p,id)=>{await p.evaluate(i=>apptDetail(i),id);await m(p).getByRole("button",{name:"Edit appointment",exact:true}).click();await p.locator('form[data-form="appointment"]').waitFor()};
 try{
  const desk=await as("desk1@example.invalid"),own=await as("dl-owner@example.invalid"),del=p=>m(p).getByRole("button",{name:"Delete appointment",exact:true});
  // A new appointment has nothing to delete.
  await desk.evaluate(()=>appointmentForm());await desk.locator('form[data-form="appointment"]').waitFor();assert.equal(await del(desk).count(),0);await desk.evaluate(()=>close());
  // Front desk: a completed visit can't be deleted, an open one can, and Close changes nothing.
  await edit(desk,"a2");assert.equal(await del(desk).count(),0);await m(desk).getByText("Only the organization administrator can delete",{exact:false}).waitFor();await desk.evaluate(()=>close());
  await edit(desk,"a1");await del(desk).scrollIntoViewIfNeeded();await shot(desk,"delete-1-edit");await del(desk).click();await desk.getByText("the patient isn\u2019t notified",{exact:false}).waitFor();await shot(desk,"delete-2-confirm");
  await m(desk).getByRole("button",{name:"Close",exact:true}).last().click();assert.ok(await store.get("records","appointments__a1"));await desk.evaluate(()=>close());
  await edit(desk,"a1");await del(desk).click();await desk.locator('form[data-form="apptdelete"]').waitFor();await del(desk).click();await desk.getByText("Appointment deleted.").waitFor();await m(desk).waitFor({state:"detached"});
  assert.equal(await desk.evaluate(()=>db.appointments.some(a=>a.id==="a1")),false);assert.equal(await store.get("records","appointments__a1"),null);
  // The administrator's screen still showed it: saving there doesn't bring it back, and the next refresh drops it.
  await own.evaluate(()=>{db.appointments.find(a=>a.id==="a1").status="Checked in";save();return EdgeSync.flushConfirmed()});assert.equal(await store.get("records","appointments__a1"),null);
  await own.evaluate(()=>EdgeSync.refresh(["appointments"]));assert.equal(await own.evaluate(()=>db.appointments.some(a=>a.id==="a1")),false);
  // Administrator: a completed visit, only with a reason.
  await edit(own,"a2");await del(own).click();const f=own.locator('form[data-form="apptdelete"]');await f.waitFor();await del(own).click();await own.getByText("Enter the reason",{exact:false}).waitFor();assert.ok(await store.get("records","appointments__a2"));
  await shot(own,"delete-3-admin");await f.locator('[name="reason"]').fill("Test visit");await del(own).click();await own.getByText("Appointment deleted.").waitFor();assert.equal(await store.get("records","appointments__a2"),null);
  assert.deepEqual(errors,[]);console.log("appointment delete browser: ok");
 }finally{await browser.close()}process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
