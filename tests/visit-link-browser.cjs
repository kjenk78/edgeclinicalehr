// Linking a note to its appointment when the note came first, and the same-day charge warning (fictional data only).
const {chromium}=require("playwright");
const assert=require("node:assert/strict"),path=require("node:path");
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";process.env.PORT="18899";process.env.OWNER_EMAIL="admin@example.invalid";
const base="http://localhost:18899",DANA="Dana Rivers, NP",OTHER="Dr Other Clinician";
(async()=>{
  const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),{verifyIdToken}=await import("../lib/identity.mjs");await import("../server.mjs");
  const c=(await loadDb({kind:"admin",role:"Administrator",uid:"owner",email:"admin@example.invalid",clinic:"",recordId:""})).clinics[0],id=c.id,at=new Date().toISOString(),today=new Date().toLocaleDateString("en-CA",{timeZone:"America/Chicago"});
  const rec=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,rid:item.id,clinic:coll==="clinics"?item.id:item.clinic,patient:coll==="patients"?item.id:item.patient||"",data:JSON.stringify(item)}});
  const wl={meds:{phen:{drug:"phentermine",decision:"Continue",dose:"37.5 mg",qty:"30"}}},note=(nid,patient,extra)=>rec("notes",{id:nid,clinic:id,patient,date:today,provider:"",type:"Follow-up",status:"Draft",dx:[],addenda:[],supervisorSignatures:[],reviewRequests:[],...extra});
  const staff=(sid,name,role,email)=>rec("staff",{id:sid,clinic:id,name,role,email,access:{status:"Active",grants:[]}}),login=async(email,role,sid)=>({coll:"users",id:(await verifyIdToken("mock:"+email)).uid,fields:{email,kind:"staff",role,clinic:id,recordId:sid,status:"Active"}});
  const pt=(pid,name)=>rec("patients",{id:pid,clinic:id,name,dob:"1980-01-01",ins:"Self pay",dx:[],meds:[],medications:[],vaccines:[]});
  await store.commit([
    rec("clinics",{...c,name:"Riverbend Test Clinic"}),staff("dana",DANA,"Clinician","dana@example.invalid"),staff("other",OTHER,"Clinician","other@example.invalid"),staff("desk","Fictional Desk","Front desk","desk@example.invalid"),
    await login("dana@example.invalid","Clinician","dana"),await login("desk@example.invalid","Front desk","desk"),
    pt("p1","Maya Ellison"),pt("p2","Jordan Sample"),pt("p3","Riley Example"),
    rec("appointments",{id:"a2",clinic:id,patient:"p2",provider:DANA,date:today,time:"09:00",duration:30,type:"Follow-up",status:"Checked in"}),
    rec("appointments",{id:"a3",clinic:id,patient:"p3",provider:DANA,date:today,time:"11:00",duration:30,type:"Follow-up",status:"Checked in"}),
    note("n3","p3",{provider:DANA,status:"Signed",cpt:"99213",specialty:"Primary care",providerSignature:{name:DANA,at},signedBody:{specialty:"Primary care",date:today,type:"Follow-up",provider:DANA,cpt:"99213",dx:[],body:"Fictional",identity:{patientId:"p3",clinicName:"Riverbend Test Clinic",name:"Riley Example",clinic:"Riverbend Test Clinic",patient:"Riley Example",dob:"1980-01-01"}}})
  ]);
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]}),errors=[];
  const open=async email=>{const p=await (await browser.newContext({viewport:{width:1280,height:950}})).newPage();p.on("pageerror",e=>errors.push(e.message));p.on("response",async r=>{if(r.status()>=400&&r.url().includes("/api/records"))errors.push(r.status()+" "+(await r.text()).slice(0,200))});await p.addInitScript(e=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e,refreshToken:"",exp:Date.now()+3600000})),email);await p.goto(base+"/app");await p.waitForFunction(()=>typeof window.db_ref==="function");await p.evaluate(cid=>{if(clinicId!==cid){clinicId=cid;render()}},id);return p};
  const shot=(p,n)=>process.env.SHOTS?p.screenshot({path:path.join(process.env.SHOTS,"visitlink-"+n+".png")}):null,form=(p,t)=>p.locator('#modal-root form[data-form="'+t+'"]');
  const all=async(coll,f)=>(await store.query("records",[["coll",coll],["clinic",id]])).map(r=>JSON.parse(r.data)).filter(f||(()=>true)),until=async(f,w)=>{for(let i=0;i<60;i++){const v=await f();if(v)return v;await new Promise(r=>setTimeout(r,250))}throw new Error("Timed out: "+w)};
  const btn=(p,n)=>p.locator("#modal-root").getByRole("button",{name:n,exact:true});
  const type=(p,t)=>p.evaluate(t=>{const e=document.querySelector('#noteForm [name="s"]');e.value=t;e.dispatchEvent(new Event("input",{bubbles:true}))},t);
  // 1. The provider starts a note before the visit is on the schedule: nothing to ask.
  const dana=await open("dana@example.invalid"),desk=await open("desk@example.invalid");
  await dana.evaluate(()=>newNote("p1"));await dana.waitForFunction(()=>page==="composer"&&noteDraft?.patient==="p1");assert.equal(await dana.locator("[data-visit-box]").count(),0);
  await type(dana,"Fictional walk-in history");
  const nid=await dana.evaluate(()=>{autosaveNote(true);return noteDraft.id});await until(async()=>(await all("notes",n=>n.id===nid))[0],"draft saved");
  // 2. The front desk then adds the appointment and is asked to link it.
  await desk.evaluate(t=>{nav("schedule");saveStaffAppointment({patient:"p1",typeId:activeTypes()[0].id,date:t,mode:staffModeOpts(activeTypes()[0])[0][0],provider:"Dana Rivers, NP",duration:"15",override:"yes",overrideTime:"10:00",time:"10:00",reason:"Walk-in"})},today);
  await desk.getByText("Link the note already started?").waitFor();await shot(desk,"desk");assert.ok(!/walk-in history/.test(await desk.locator("#modal-root").innerText()));
  await btn(desk,"Link").click();let n=await until(async()=>(await all("notes",n=>n.id===nid&&n.appointment))[0],"linked");const aid=n.appointment;assert.equal(n.visitLink.by,"Front desk");
  // 3. The provider's draft is still open and doesn't know. More typing keeps both the text and the link.
  await type(dana,"Fictional walk-in history, updated");await dana.evaluate(()=>{autosaveNote(true);return EdgeSync.flushConfirmed()});
  n=(await all("notes",n=>n.id===nid))[0];assert.equal(n.appointment,aid);assert.match(JSON.stringify(n),/history, updated/);
  // 4. New note for someone on today's schedule: asked, and it uses the appointment.
  await dana.evaluate(()=>newNote("p2"));await dana.getByText("Is this note for today").waitFor();await shot(dana,"ask");await btn(dana,"Use this appointment").click();await dana.waitForFunction(()=>noteDraft?.patient==="p2");assert.equal(await dana.evaluate(()=>noteDraft.appointment),"a2");
  // 5. A signed note that isn't linked: Start encounter offers it instead of a blank second note.
  const before=JSON.stringify((await all("notes",n=>n.id==="n3"))[0].signedBody);
  await dana.evaluate(()=>newNote("p3",db.appointments.find(a=>a.id==="a3")));await dana.getByText("A note was already started").waitFor();assert.equal((await all("notes",n=>n.patient==="p3")).length,1);
  await dana.evaluate(()=>{close();openNote("n3")});await dana.locator("[data-visit-box]").first().waitFor();await shot(dana,"signed");
  // 6. Checkout from the note, then from the appointment: warned before a second charge.
  await desk.evaluate(()=>{close();checkoutForm("n3")});const pay=async f=>{await f.locator('[name="amount"]').fill("40.00");await f.locator('[name="reason"]').fill("Test fee");await f.locator('[name="confirmed"]').check()};
  let f=form(desk,"visitcheckout");await f.waitFor();assert.equal(await f.locator('[name="separateVisit"]').count(),0);await pay(f);await f.locator("button[type=submit]").click();await until(async()=>(await all("patientCharges")).length===1,"first charge");
  await desk.evaluate(()=>{close();apptCheckoutForm("a3")});f=form(desk,"apptcheckout");await f.getByText("already has a visit charge").waitFor();assert.equal(await f.locator('[name="separateVisit"]').isVisible(),true);assert.ok(!/<\w/.test(await f.innerText()),"no raw markup");await shot(desk,"warn");await pay(f);await f.locator("button[type=submit]").click();
  await desk.evaluate(()=>saveApptCheckout({id:"a3",confirmed:"yes",amount:"40.00",kind:"Cash pay visit",reason:"x",expectedFee:document.querySelector('[name="expectedFee"]').value}));await desk.waitForTimeout(500);assert.equal(await desk.evaluate(()=>db.patientCharges.length),1,"no second charge without confirming");
  // Linking from that window settles it: the visit is already checked out.
  await btn(desk,"Link note").click();await btn(desk,"Link").click();await until(async()=>(await all("notes",n=>n.id==="n3"&&n.appointment==="a3"))[0],"signed note linked");
  await desk.waitForFunction(()=>db.notes.find(n=>n.id==="n3")?.appointment==="a3"); // the server has it first; the screen follows a moment later
  assert.equal(JSON.stringify((await all("notes",n=>n.id==="n3"))[0].signedBody),before,"signed content unchanged");
  assert.equal(await desk.evaluate(()=>apptCheckoutReady(db.appointments.find(a=>a.id==="a3"))),false);assert.equal(await desk.evaluate(()=>checkoutStatus(db.notes.find(n=>n.id==="n3"))),"Checked out");
  // A true second visit the same day can still be charged once staff confirm it.
  await store.commit([rec("appointments",{id:"a5",clinic:id,patient:"p3",provider:DANA,date:today,time:"15:00",duration:30,type:"Follow-up",status:"Checked in"})]);
  await desk.evaluate(async()=>{close();await EdgeSync.flushConfirmed();await EdgeSync.refresh(["appointments"]);apptCheckoutForm("a5")});f=form(desk,"apptcheckout");await pay(f);await f.locator('[name="separateVisit"]').check();await f.locator("button[type=submit]").click();
  await until(async()=>(await all("patientCharges")).length===2,"confirmed second charge");
  assert.deepEqual(errors,[]);await browser.close();console.log("Visit link browser test passed");process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
