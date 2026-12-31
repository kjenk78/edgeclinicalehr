// Real local server and browser, fictional appointment, secure private questionnaire.
// No emails/texts are sent; the test seeds a random DOB-protected link as the notifier would.
const {chromium}=require("playwright"),assert=require("node:assert/strict"),crypto=require("node:crypto"),Q=require("../dist/aesthetics-intake.cjs");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"aes-owner@example.invalid",PORT:"18996"});const base="http://127.0.0.1:18996";
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),clinic=(await loadDb({kind:"admin",uid:"owner"})).clinics[0].id;
 const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic,patient:coll==="patients"?x.id:x.patient||"",data:JSON.stringify({clinic,...x})}});
 const day=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Chicago"}).format(new Date());
 const patient={id:"p1",name:"Fictional Aesthetic Patient",dob:"1990-01-01",status:"Active",dx:[],docs:[],medications:[],vitalsLog:[],screenings:[],email:"patient@example.invalid",phone:"6155550100",smsConsent:"Yes"};
 await store.commit([rec("staff",{id:"doc",name:"Test Clinician",role:"Clinician",email:"doc@example.invalid",access:{status:"Active",grants:[],history:[]}}),{coll:"invites",id:encodeURIComponent("doc@example.invalid"),fields:{kind:"staff",role:"Clinician",clinic,recordId:"doc"}},rec("patients",patient),rec("patients",{...patient,id:"p2",name:"Fictional Walk-in",screenings:[]}),rec("appointments",{id:"a1",patient:"p1",date:day,time:"13:00",type:"Consultation",status:"Scheduled",provider:"Test Clinician",screeners:[]})]);
 await import("../server.mjs");for(let i=0;i<40;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const b=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]}),errors=[];
 const doc=await (await b.newContext({viewport:{width:1440,height:1000}})).newPage();
 doc.on("dialog",d=>d.accept());doc.on("pageerror",e=>errors.push(e.message));
 const saved=async(c,id)=>JSON.parse((await store.get("records",c+"__"+id)).data),flush=()=>doc.evaluate(()=>EdgeSync.flushConfirmed()),box=doc.locator("#modal-root");
 const fill=async l=>{await l.locator('[name="treatment"]').selectOption(Q.treatments[5]);for(const [k] of Q.fields)await l.locator('[name="'+k+'"]').fill(k==="goals"?"Fictional cosmetic consultation":k==="medications"?"Fictional medication disclosure":"None reported");for(const [k] of Q.items)await l.locator('[name="'+k+'"]').selectOption(k==="coldBlood"?"Yes":k==="toxinAllergy"?"Not sure":k==="swallow"?"Prefer not to answer":"No")};
 try{
  await doc.addInitScript(()=>window===window.top&&sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:doc@example.invalid",refreshToken:"",exp:Date.now()+3600000})));await doc.goto(base+"/app");await doc.waitForFunction(()=>typeof window.db_ref==="function");
  await doc.evaluate(()=>{nav("schedule");assignScreenerForm("a1")});await box.locator('[name="screen_aestheticsIntake"]').check();await box.getByRole("button",{name:"Save screening assignments"}).click();await flush();
  assert.ok((await saved("appointments","a1")).screeners.includes(Q.KIND));
  const token=crypto.randomBytes(24).toString("base64url"),hash=crypto.createHash("sha256").update(token).digest("hex");
  await store.commit([{coll:"screeningLinks",id:hash,fields:{clinic,patient:"p1",appointment:"a1",tools:JSON.stringify([Q.KIND]),createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+864e5).toISOString()}}]);
  const p=await (await b.newContext({viewport:{width:390,height:844}})).newPage();p.on("pageerror",e=>errors.push(e.message));
  await p.goto(base+"/questionnaires#"+token);await p.locator("#dob").fill(patient.dob);await p.getByRole("button",{name:"Continue"}).click();await p.getByRole("button",{name:Q.NAME}).click();
  assert.equal(await p.locator('[name="coldBlood"]').inputValue(),"");
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+"/aesthetics-patient-form.png"});
  await fill(p.locator("#questionnaire"));await p.getByRole("button",{name:"Submit questionnaire"}).click();await p.getByText("Your responses were received.",{exact:false}).waitFor();
  await doc.reload();await doc.waitForFunction(()=>typeof window.db_ref==="function");
  await doc.evaluate(()=>{chart("p1");newNote("p1",db.appointments.find(a=>a.id==="a1"),true);templatePicker()});
  await doc.locator('[data-action="procedurenote:aesthetics"]').click();await doc.locator('[data-aes-field="visit"]').selectOption("Consultation");
  await doc.getByText("Clinical review prompts",{exact:true}).waitFor();
  assert.match(await doc.evaluate(()=>EdgeAesthetics.content(noteDraft)),/Patient-reported aesthetics health history · Patient questionnaire link/);
  assert.match(await doc.evaluate(()=>EdgeAesthetics.content(noteDraft)),/Fictional medication disclosure/);
  assert.match(await doc.evaluate(()=>EdgeAesthetics.content(noteDraft)),/CoolSculpting\/CoolSculpting Elite/);
  assert.match(await doc.evaluate(()=>EdgeAesthetics.validate(noteDraft)),/Review the submitted/);
  const section=doc.locator(".aes-section",{hasText:"New patient aesthetics health history"}).first();
  if(process.env.SHOTS)await section.screenshot({path:process.env.SHOTS+"/aesthetics-encounter-review.png"});
  await section.getByRole("button",{name:"Review",exact:true}).click();await box.locator('[name="confirmed"]').check();await box.getByRole("button",{name:"Document review"}).click();assert.equal(await doc.evaluate(()=>P("p1").screenings[0].review),null);
  await box.locator('[name="note"]').fill("Reviewed fictional responses; cryolipolysis deferred pending clinical assessment. Clarified questions with patient.");await box.getByRole("button",{name:"Document review"}).click();await flush();
  assert.ok((await saved("patients","p1")).screenings[0].review);
  assert.equal(await doc.evaluate(()=>EdgeAesthetics.validate(noteDraft)),"");
  await doc.locator('[data-aes-field="assessment"]').fill("Fictional assessment; treatment not performed.");
  await doc.locator('.note-actionbar [data-action="signnote"]').click();await doc.locator('[name="pin"]').fill("4826");await doc.locator('[name="pin2"]').fill("4826");
  for(const c of await box.locator('input[type="checkbox"][required]').all())await c.check();await box.locator('button[type="submit"]').click();await doc.waitForFunction(()=>db.notes.some(n=>n.signedBody?.aesthetics));await flush();
  let signed=JSON.parse((await store.query("records",[["coll","notes"]])).find(r=>JSON.parse(r.data).signedBody?.aesthetics).data);
  assert.ok(signed.signedBody.screeningSnapshot.some(r=>r.kind===Q.KIND&&r.review));assert.match(signed.signedBody.body,/Fictional medication disclosure/);assert.match(signed.signedBody.body,/cryolipolysis deferred/);
  // Staff-assisted form on an encounter without any scheduled appointment.
  await doc.evaluate(()=>chart("p2"));await doc.locator('[data-aes-action="new"]').click();await doc.locator('[data-aes-action="intake-complete"]').click();await fill(box);await box.getByRole("button",{name:"Save result"}).click();await flush();
  const walkin=(await saved("patients","p2")).screenings[0];assert.equal(walkin.source,"Patient-reported (staff-assisted)");assert.equal(walkin.review,null);assert.ok(walkin.encounter);assert.match(await doc.evaluate(()=>EdgeAesthetics.content(noteDraft)),/Patient-reported \(staff-assisted\)/);
  assert.deepEqual(errors,[]);console.log("Aesthetics intake browser passed: assignment, private DOB-verified patient submission, specific prompts, mandatory clinical review, signed note, staff-assisted form.");
 }finally{await b.close()}
 process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
