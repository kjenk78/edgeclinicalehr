// AI scribe in the real local server and browser, with a pretend microphone and made-up drafts. Run: node tests/scribe-browser.cjs
const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"scribe-owner@example.invalid",PORT:"18983",EDGE_SCRIBE_MODE:"demo"});
const base="http://127.0.0.1:18983";
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),clinic=(await loadDb({kind:"admin",uid:"o"})).clinics[0].id;
 const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic,patient:coll==="patients"?x.id:x.patient||"",data:JSON.stringify(x)}});
 const staff=(id,name,role)=>[rec("staff",{id,clinic,name,role,email:id+"@example.invalid",access:{status:"Active",grants:[],history:[]}}),{coll:"invites",id:encodeURIComponent(id+"@example.invalid"),fields:{kind:"staff",role,clinic,recordId:id}}];
 const note=(id,o)=>rec("notes",{id,clinic,patient:"p1",date:"2026-12-27",provider:"Fictional Provider",type:"Follow-up",specialty:"Primary care",status:"Draft",dx:[["I10","Essential (primary) hypertension"]],addenda:[],supervisorSignatures:[],reviewRequests:[],...o});
 await store.commit([...staff("doc1","Fictional Provider","Clinician"),...staff("doc2","Second Provider","Clinician"),rec("patients",{id:"p1",clinic,name:"Sample Patient",dob:"1970-01-01",ins:"Self pay",dx:[],medications:[]}),note("n1",{history:"Typed before the visit."}),note("n2",{})]);
 await import("../server.mjs");for(let i=0;i<40;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"]}),errors=[];
 const as=async(email,o={})=>{const ctx=await browser.newContext({viewport:{width:1280,height:1000},permissions:["microphone"],...o}),p=await ctx.newPage();p.on("pageerror",e=>errors.push(e.message));p.on("dialog",d=>d.accept());await p.addInitScript(e=>window===window.top&&sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e,refreshToken:"",exp:Date.now()+3600000})),email);p.enter=async()=>{await p.goto(base+"/app");await p.waitForFunction(()=>typeof window.db_ref==="function")};await p.enter();return p};
 const shot=async(p,n)=>{if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+"/"+n+".png"})},say=(p,t)=>p.getByText(t,{exact:false}).first().waitFor();
 const open=(p,id)=>p.evaluate(id=>openClinicalEncounter(scoped("notes").find(n=>n.id===id)),id);
 const record=async p=>{await p.getByRole("button",{name:"Record visit"}).click();await p.locator('[name="consent"]').check();await p.getByRole("button",{name:"Start recording"}).click();await p.locator("#edge-scribe-bar").waitFor()};
 try{
  // The administrator turns it on for one provider.
  const admin=await as("scribe-owner@example.invalid"),doc=await as("doc1@example.invalid");await open(doc,"n1");assert.equal(await doc.locator("[data-scribe-panel]").count(),0,"hidden until turned on");
  await admin.evaluate(id=>siteManageForm(id),clinic);await admin.locator('[data-scribe^="site:"]').click();await admin.getByRole("button",{name:"Turn on",exact:true}).click();await say(admin,"Check the confirmation box first.");
  await admin.getByLabel("Fictional Provider").check();await admin.locator('[name="confirmed"]').check();assert.equal(await admin.locator("[data-scribe-site] [role=status]").innerText(),"");await shot(admin,"scribe-settings");await admin.getByRole("button",{name:"Turn on",exact:true}).click();await say(admin,"Saved. Providers see the change");
  const other=await as("doc2@example.invalid");await open(other,"n2");assert.equal(await other.locator("[data-scribe-panel]").count(),0,"only the chosen provider");
  // The unlimited add-on shows on the clinic's bill.
  await admin.locator('[name="extra"]').fill("20");await admin.getByRole("button",{name:"Save changes"}).click();await say(admin,"of 60 hours (20 extra at no charge)");assert.equal(await admin.locator('[name="extraOnce"]').inputValue(),"1");await shot(admin,"scribe-override");await admin.locator('[name="extra"]').fill("0");
  await admin.locator('[name="unlimited"]').check();await shot(admin,"scribe-addon");await admin.getByRole("button",{name:"Save changes"}).click();await say(admin,"of unlimited hours");await admin.evaluate(()=>{close();nav("billingusage")});await admin.getByRole("cell",{name:"$19.00"}).first().waitFor();await shot(admin,"scribe-bill");
  await admin.evaluate(id=>EdgeScribe&&document.body.insertAdjacentHTML("beforeend",EdgeScribe.siteRow(id).button),clinic);await admin.locator('[data-scribe^="site:"]').last().click();await admin.locator('[name="unlimited"]').uncheck();await admin.getByRole("button",{name:"Save changes"}).click();await say(admin,"of 40 hours");
  // Consent comes first, then recording.
  await doc.enter();await open(doc,"n1");await doc.locator("[data-scribe-panel]").scrollIntoViewIfNeeded();await shot(doc,"scribe-note");
  await doc.getByRole("button",{name:"Record visit"}).click();await doc.getByRole("button",{name:"Start recording"}).click();await say(doc,"once everyone has agreed");await shot(doc,"scribe-consent");
  await doc.locator('[name="consent"]').check();await doc.getByRole("button",{name:"Start recording"}).click();const bar=doc.locator("#edge-scribe-bar");await bar.waitFor();assert.match(await bar.innerText(),/Recording.*Sample Patient/s);
  await bar.getByRole("button",{name:"Pause"}).click();assert.match(await bar.innerText(),/Paused/);await bar.getByRole("button",{name:"Resume"}).click();
  // It keeps going while the provider looks elsewhere, and a second recording can't start.
  await doc.evaluate(()=>chart("p1"));assert.equal(await bar.count(),1);await open(doc,"n2");assert.match(await doc.locator("[data-scribe-slot]").innerText(),/Finish the other recording/);await open(doc,"n1");
  // Fifteen idle minutes hide the chart but don't end the recording.
  await doc.evaluate(()=>{const r=Date.now;Date.now=()=>r()+14.5*60e3;setTimeout(()=>Date.now=r,2500)});await say(doc,"The chart is hidden for privacy.");await doc.waitForTimeout(1800);await doc.getByRole("button",{name:"Show the chart"}).click();assert.equal(await bar.count(),1);
  await shot(doc,"scribe-recording");await bar.getByRole("button",{name:"Finish and write draft"}).click();
  // Review: correct, choose, add below what was typed.
  await say(doc,"What the AI heard");await shot(doc,"scribe-review");const box=doc.locator("[data-scribe-review]");await box.locator('[data-scribe-text="plan"]').fill("Corrected plan.");await box.locator('[data-scribe-pick="exam"]').uncheck();await box.getByRole("button",{name:"Add selected to note"}).click();await say(doc,"I reviewed and corrected the AI scribe text.");
  const n=await doc.evaluate(()=>structuredClone(noteDraft));assert.match(n.history,/^Typed before the visit\.\nHome blood pressure/);assert.equal(n.p,"Corrected plan.");assert.equal((n.exam||"")+(n.o||""),"","unticked sections stay out");assert.match(n.s,/Denies chest pain/);assert.equal(await doc.locator('#noteForm [name="p"]').inputValue(),"Corrected plan.");assert.deepEqual(n.dx,[["I10","Essential (primary) hypertension"]]);
  await doc.waitForFunction(()=>!document.querySelector('[data-scribe="review:n1"]'));await doc.waitForTimeout(500);assert.equal((await store.query("scribeSessions",[["held","true"]])).length,0,"the stored draft is erased");
  await doc.evaluate(()=>scrollTo(0,0));await shot(doc,"scribe-added");
  // Signing waits for the review.
  const sign=doc.locator('.note-actionbar [data-action="signnote"]');await sign.click();await say(doc,"Review the AI scribe text, then check the box");assert.equal(await doc.locator("#modal-root .modal").count(),0);
  await doc.locator('[name="scribeReviewed"]').check();await sign.click();await doc.locator('[name="pin"]').fill("4826");if(await doc.locator('[name="pin2"]').count())await doc.locator('[name="pin2"]').fill("4826");for(const c of await doc.locator('#modal-root input[type="checkbox"][required]').all())await c.check();await doc.locator('#modal-root button[type="submit"]').click();await doc.waitForFunction(()=>!!db.notes.find(n=>n.id==="n1")?.signedBody);await doc.evaluate(()=>EdgeSync.flushConfirmed());assert.ok(JSON.parse((await store.get("records","notes__n1")).data).signedBody);
  // A draft left behind is still there after a reload, and can be discarded. Cancel deletes a recording.
  await open(doc,"n2");await record(doc);await doc.waitForTimeout(700);await bar.getByRole("button",{name:"Finish and write draft"}).click();await say(doc,"What the AI heard");await doc.enter();await open(doc,"n2");await doc.getByRole("button",{name:"Review draft"}).click();await doc.getByRole("button",{name:"Discard draft"}).click();await doc.getByRole("button",{name:"Record visit"}).waitFor();
  await record(doc);await bar.getByRole("button",{name:"Cancel"}).click();await bar.waitFor({state:"detached"});await doc.getByRole("button",{name:"Record visit"}).waitFor();
  // With and without a structured template, every section lands in a box the provider can see.
  for(const tpl of [true,false]){await doc.evaluate(on=>{captured();if(!on)document.querySelector('[data-action="psytpl:off"]').click()},tpl);await doc.waitForTimeout(300);assert.equal(await doc.evaluate(()=>!!psyActive(noteDraft)),tpl);await record(doc);await doc.waitForTimeout(700);await bar.getByRole("button",{name:"Finish and write draft"}).click();await doc.getByRole("button",{name:"Add selected to note"}).click();await say(doc,"I reviewed and corrected the AI scribe text.");const seen=await doc.evaluate(()=>[...document.querySelectorAll("#noteForm textarea,#noteForm input")].map(e=>e.value).join("\n"));for(const x of ["Follow-up for blood pressure","Home blood pressure readings","Denies chest pain","Mild tenderness","Blood pressure above goal","Continue lisinopril"])assert.ok(seen.includes(x),tpl+" "+x);await doc.waitForFunction(()=>!!document.querySelector('[data-scribe^="consent:"]'))}
  // A failed draft keeps the recording for another try.
  await open(doc,"n2");await doc.route("**/api/scribe/draft",r=>r.abort());await record(doc);await doc.waitForTimeout(700);await bar.getByRole("button",{name:"Finish and write draft"}).click();await doc.getByRole("button",{name:"Try again"}).waitFor();await doc.unroute("**/api/scribe/draft");await doc.getByRole("button",{name:"Try again"}).click();await say(doc,"What the AI heard");
  await doc.setViewportSize({width:390,height:800});assert.ok(await doc.evaluate(()=>document.querySelector("[data-scribe-review]").scrollWidth<=document.querySelector("[data-scribe-review]").clientWidth+1),"fits a phone");await shot(doc,"scribe-phone");
  assert.deepEqual(errors,[]);console.log("AI scribe browser test passed");
 }finally{await browser.close()}
 process.exit(process.exitCode||0);
})().catch(e=>{console.error(e);process.exit(1)});
