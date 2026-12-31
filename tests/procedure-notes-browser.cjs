// Actual /app server, memory store, mock identities, fictional records only.
const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"procedure-owner@example.invalid",PORT:"18992"});
const base="http://127.0.0.1:18992";
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),clinic=(await loadDb({kind:"admin",uid:"owner"})).clinics[0].id;
 const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic,patient:coll==="patients"?x.id:x.patient||"",data:JSON.stringify(x)}});
 const staff=(id,name,role)=>[rec("staff",{id,clinic,name,role,email:id+"@example.invalid",access:{status:"Active",grants:[],history:[]}}),{coll:"invites",id:encodeURIComponent(id+"@example.invalid"),fields:{kind:"staff",role,clinic,recordId:id}}];
 await store.commit([...staff("provider","Fictional Provider","Clinician"),...staff("rn","Fictional Nurse","Nurse"),...staff("desk","Fictional Desk","Front desk"),rec("patients",{id:"p1",clinic,name:"Sample Patient",dob:"1990-01-01",ins:"Self pay",status:"Active",dx:[],medications:[]})]);
 await import("../server.mjs");
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]}),errors=[];
 const as=async id=>{const p=await (await browser.newContext({viewport:{width:1440,height:1000}})).newPage();p.on("pageerror",e=>errors.push(e.message));p.on("dialog",d=>d.accept());await p.addInitScript(e=>window===window.top&&sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e+"@example.invalid",refreshToken:"",exp:Date.now()+3600000})),id);await p.goto(base+"/app");await p.waitForFunction(()=>typeof window.db_ref==="function");await p.evaluate(()=>chart("p1"));return p};
 const flush=p=>p.evaluate(()=>EdgeSync.flushConfirmed());
 try{
  const desk=await as("desk");assert.equal(await desk.locator('[data-aes-action="new"]').count(),0);assert.equal(await desk.locator('[data-iv-action="new"]').count(),0);
  const doc=await as("provider");await doc.locator('[data-aes-action="new"]').click();await doc.locator("#noteForm").waitFor();
  await doc.locator('[data-aes-field="visit"]').selectOption("Treatment");
  await doc.locator('[data-aes-field="consent"]').selectOption("Confirmed documented");
  await doc.locator('[data-aes-field="assessment"]').fill("Synthetic documented assessment.");
  await doc.locator('[data-aes-field="aftercare"]').fill("Synthetic documented aftercare.");
  await doc.locator('[data-aes-field="response"]').fill("Synthetic documented response.");
  await doc.locator('[data-aes-action="product-add:Neurotoxin"]').click();
  let prod=doc.locator("[data-aes-product]").first();await prod.locator('[data-aes-field="name"]').fill("Sample neurotoxin");await prod.locator('[data-aes-field="lot"]').fill("LOT-1");await prod.locator('[data-aes-field="expiry"]').fill("2030-01-01");await prod.locator('[data-aes-field="administered"]').fill("2.5");await prod.locator('[data-aes-field="waste"]').fill("0");
  await doc.locator("[data-aes-map]").click({position:{x:120,y:130}});
  let pt=doc.locator("[data-aes-point]").first();await pt.locator('[data-aes-field="site"]').fill("Recorded site");await pt.locator('[data-aes-field="amount"]').fill("2.5");
  await doc.locator('[data-aes-action="product-add:Dermal filler"]').click();
  const filler=doc.locator("[data-aes-product]").nth(1);await filler.locator('[data-aes-field="name"]').fill("Sample filler");await filler.locator('[data-aes-field="lot"]').fill("LOT-2");await filler.locator('[data-aes-field="expiry"]').fill("2030-01-01");await filler.locator('[data-aes-field="administered"]').fill("0.4");await filler.locator('[data-aes-field="waste"]').fill("0");
  await doc.locator('[data-aes-action="view:Patient left"]').click();await doc.locator('[data-aes-action="point-add"]').click();pt=doc.locator("[data-aes-point]").first();await pt.locator('[data-aes-field="site"]').fill("Recorded second site");await pt.locator('[data-aes-field="amount"]').fill("0.4");
  await doc.locator('.note-actionbar [data-action="savedraft"]').click();await flush(doc);
  let row=(await store.query("records",[["coll","notes"]])).find(r=>JSON.parse(r.data).aesthetics);assert.ok(row,"draft saved");let n=JSON.parse(row.data);assert.equal(n.aesthetics.products.length,2);assert.equal(n.aesthetics.points.length,2);
  // Reopen the saved draft; no default clinical findings or charges are created.
  await doc.evaluate(id=>openNote(id),n.id);await doc.locator('#noteForm [data-aes-field="visit"]').waitFor();
  await doc.locator('.note-actionbar [data-action="signnote"]').click();
  await doc.locator('[name="pin"]').fill("4826");await doc.locator('[name="pin2"]').fill("4826");for(const c of await doc.locator('#modal-root input[type="checkbox"][required]').all())await c.check();
  await doc.locator('#modal-root button[type="submit"]').click();await doc.waitForFunction(()=>db.notes.some(n=>n.aesthetics&&n.signedBody));await flush(doc);
  row=(await store.query("records",[["coll","notes"]])).find(r=>JSON.parse(r.data).aesthetics);n=JSON.parse(row.data);assert.ok(n.signedBody?.aesthetics);assert.equal(n.signedBody.aesthetics.points.length,2);
  const html=await doc.evaluate(id=>noteDocument(db.notes.find(n=>n.id===id),true),n.id);assert.match(html,/Sample neurotoxin/);assert.match(html,/2.5 units/);assert.match(html,/0.4 mL/);assert.match(html,/facial injection map/);
  assert.equal((await store.query("records",[["coll","dispenses"]])).length,0);
  const nurse=await as("rn");assert.equal(await nurse.locator('[data-aes-action="new"]').count(),0);
  await nurse.locator('[data-iv-action="new"]').click();
  const f=(key,value)=>nurse.locator('[data-iv-root] [data-iv-field="'+key+'"]').first().fill(value);
  const s=(key,value)=>nurse.locator('[data-iv-root] [data-iv-field="'+key+'"]').selectOption(value);
  await s("type","IV therapy");await s("provider","provider");await s("consent","Confirmed documented");await s("outcome","Completed");
  for(const [k,v] of Object.entries({orderRef:"Existing synthetic order",indication:"Synthetic indication",fluid:"Recorded fluid",orderedVolume:"Actual order volume",orderedRate:"Actual order rate",actualVolume:"Actual recorded volume",actualRate:"Actual recorded rate",access:"Peripheral",site:"Recorded site",preAssessment:"Recorded pre-assessment",postAssessment:"Recorded post-assessment",startDate:"2026-12-30",endDate:"2026-12-30",start:"10:00",end:"11:00"}))await f(k,v);
  await nurse.locator('[data-iv-action="add-additive"]').click();await f("name","NAD+");await f("orderedDose","Existing ordered amount");await f("administeredDose","Recorded actual amount");await f("route","As ordered");
  await nurse.locator('[data-iv-action="add-monitoring"]').click();await nurse.locator('[data-iv-monitoring] [data-iv-field="time"]').fill("10:30");await nurse.locator('[data-iv-monitoring] [data-iv-field="vitals"]').fill("Actual measurements recorded");
  await nurse.locator("[data-iv-attest]").check();await nurse.locator('[data-iv-action="sign"]').click();await flush(nurse);
  let iv=JSON.parse((await store.query("records",[["coll","nurseNotes"]]))[0].data);assert.equal(iv.ivTherapy.additives[0].name,"NAD+");assert.equal(iv.cosign.status,"Pending");assert.equal(iv.nurseName,"Fictional Nurse");
  await doc.evaluate(()=>EdgeSync.refresh(["nurseNotes"]).then(()=>render()));await doc.evaluate(id=>nurseNoteView(id),iv.id);await doc.locator('[data-iv-action^="cosign:"]').click();await flush(doc);
  iv=JSON.parse((await store.query("records",[["coll","nurseNotes"]]))[0].data);assert.equal(iv.cosign.status,"Co-signed");assert.equal(iv.cosign.byName,"Fictional Provider");assert.ok(!errors.length,errors.join("\n"));
  console.log("Procedure browser tests passed: dual aesthetic products, map persistence, PIN signature, IV RN → provider co-sign, access and no dispensing.");
 }finally{await browser.close();}
})().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});
