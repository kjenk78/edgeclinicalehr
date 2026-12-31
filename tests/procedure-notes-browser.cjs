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
  const cameraBtn=key=>doc.locator('[data-aes-photo="'+key+'"] [data-aes-action="photo-camera"]'),camera=doc.locator('dialog.aes-camera');
  assert.ok(await cameraBtn("Before").isDisabled());assert.ok(await cameraBtn("After").isDisabled());
  assert.ok(await doc.locator('[data-aes-upload="Before"]').isDisabled());
  // A deterministic fictional camera stream uses a real browser MediaStream and video element.
  // No physical device or real patient photographs are accessed in these tests.
  await doc.evaluate(()=>{
   window.testCameraTracks=[];window.testCameraDenied=false;
   Object.defineProperty(navigator.mediaDevices,"getUserMedia",{configurable:true,value:async options=>{
    if(options.audio!==false)throw new Error("Camera must never request sound");
    if(window.testCameraDenied)throw new DOMException("Denied","NotAllowedError");
    const canvas=document.createElement("canvas");canvas.width=320;canvas.height=240;const ctx=canvas.getContext("2d");
    ctx.fillStyle="#295b84";ctx.fillRect(0,0,320,240);ctx.fillStyle="#fff";ctx.fillRect(25,20,80,60);
    const stream=canvas.captureStream(15);window.testCameraTracks.push(...stream.getTracks());let i=0;
    const timer=setInterval(()=>{if(stream.getTracks().every(t=>t.readyState==="ended"))return clearInterval(timer);ctx.fillStyle=i++%2?"#55a0a2":"#99aacc";ctx.fillRect(100,100,20,20)},45);
    return stream;
   }});
  });
  await doc.locator('[data-aes-field="photoConsent"]').selectOption("Confirmed documented");
  assert.ok(await cameraBtn("Before").isEnabled());assert.ok(await cameraBtn("After").isEnabled());
  await doc.evaluate(()=>window.testCameraDenied=true);await cameraBtn("Before").click();await camera.getByText(/camera could not be opened/).waitFor();await camera.getByRole("button",{name:"Cancel"}).click();
  await doc.evaluate(()=>window.testCameraDenied=false);await cameraBtn("Before").click();await doc.waitForFunction(()=>document.querySelector('[data-camera-video]')?.videoWidth>0&&!document.querySelector('[data-camera-capture]')?.disabled);
  await camera.getByRole("button",{name:"Capture photo"}).click();await camera.locator("[data-camera-image]").waitFor();assert.equal(await doc.evaluate(()=>!!noteDraft.aesthetics.photos.Before),false,"capture does not attach until confirmed");
  assert.equal(await doc.evaluate(()=>window.testCameraTracks.at(-1).readyState),"ended","stops camera while confirming");
  await camera.getByRole("button",{name:"Retake / retry"}).click();await doc.waitForFunction(()=>document.querySelector('[data-camera-video]')?.videoWidth>0&&!document.querySelector('[data-camera-capture]')?.disabled);
  await camera.getByRole("button",{name:"Capture photo"}).click();await camera.getByRole("button",{name:"Use photo"}).click();await doc.locator('[data-aes-photo="Before"] img').waitFor();
  const before=await doc.evaluate(()=>noteDraft.aesthetics.photos.Before.data);
  assert.match(before,/^data:image\/jpeg;base64,/);assert.ok(before.length<=42000);
  // The original upload path remains available alongside camera capture.
  const upload=await doc.evaluate(()=>{let c=document.createElement("canvas");c.width=32;c.height=24;let x=c.getContext("2d");x.fillStyle="orange";x.fillRect(0,0,32,24);return c.toDataURL("image/png").split(",")[1]});
  await doc.locator('[data-aes-upload="After"]').setInputFiles({name:"fictional.png",mimeType:"image/png",buffer:Buffer.from(upload,"base64")});await doc.locator('[data-aes-photo="After"] img').waitFor();
  const uploaded=await doc.evaluate(()=>noteDraft.aesthetics.photos.After.data);
  await cameraBtn("After").click();await doc.waitForFunction(()=>document.querySelector('[data-camera-video]')?.videoWidth>0&&!document.querySelector('[data-camera-capture]')?.disabled);
  await camera.getByRole("button",{name:"Cancel"}).click();assert.equal(await doc.evaluate(()=>noteDraft.aesthetics.photos.After.data),uploaded);
  assert.equal(await doc.evaluate(()=>window.testCameraTracks.at(-1).readyState),"ended");
  await cameraBtn("After").click();await doc.waitForFunction(()=>document.querySelector('[data-camera-video]')?.videoWidth>0&&!document.querySelector('[data-camera-capture]')?.disabled);
  await camera.getByRole("button",{name:"Capture photo"}).click();await camera.getByRole("button",{name:"Use photo"}).click();
  assert.notEqual(await doc.evaluate(()=>noteDraft.aesthetics.photos.After.data),uploaded);assert.equal(await doc.evaluate(()=>noteDraft.aesthetics.photos.Before.data),before);
  assert.ok(await doc.evaluate(()=>window.testCameraTracks.every(t=>t.readyState==="ended")));
  // Switching the note UI must release the camera instead of leaving it on.
  await cameraBtn("After").click();await doc.waitForFunction(()=>document.querySelector('[data-camera-video]')?.videoWidth>0&&!document.querySelector('[data-camera-capture]')?.disabled);
  await doc.evaluate(()=>render());await camera.waitFor({state:"detached"});
  assert.ok(await doc.evaluate(()=>window.testCameraTracks.every(t=>t.readyState==="ended")));


  await doc.locator('[data-aes-field="consent"]').selectOption("Confirmed documented");
  await doc.locator('[data-aes-field="assessment"]').fill("Synthetic documented assessment.");
  await doc.locator('[data-aes-field="aftercare"]').fill("Synthetic documented aftercare.");
  await doc.locator('[data-aes-field="response"]').fill("Synthetic documented response.");
  await doc.locator('[data-aes-action="product-add:Neurotoxin"]').click();
  let prod=doc.locator("[data-aes-product]").first();await prod.locator('[data-aes-field="name"]').fill("Sample neurotoxin");await prod.locator('[data-aes-field="lot"]').fill("LOT-1");await prod.locator('[data-aes-field="expiry"]').fill("2030-01-01");await prod.locator('[data-aes-field="administered"]').fill("2.5");await prod.locator('[data-aes-field="waste"]').fill("0");
  const plot=async id=>{await doc.locator("[data-aes-template]").selectOption(id);await doc.locator('[data-aes-action="template-plot"]').click()};
  await plot("glabella");assert.equal(await doc.locator('[data-aes-point]').count(),5);assert.equal(await doc.locator('[data-aes-action="template-confirm"]').count(),5);
  assert.deepEqual(await doc.evaluate(()=>noteDraft.aesthetics.points.map(q=>q.amount)),Array(5).fill(""));
  assert.match(await doc.evaluate(()=>EdgeAestheticRecord.validate(noteDraft.aesthetics,true)),/confirm or remove/i);
  assert.doesNotMatch(await doc.evaluate(()=>EdgeAestheticRecord.sections(noteDraft.aesthetics).OBJECTIVE),/Site 1:/);
  await plot("glabella");assert.equal(await doc.locator('[data-aes-point]').count(),5);
  await plot("forehead-glabella");assert.equal(await doc.locator('[data-aes-action="template-confirm"]').count(),10,"existing overlap is not duplicated");
  let placeholder=doc.locator('[data-aes-point]').first();await placeholder.locator('[data-aes-action="template-confirm"]').click();assert.equal(await doc.locator('[data-aes-action="template-confirm"]').count(),10);
  await placeholder.locator('[data-aes-field="site"]').fill("Fictional confirmed location");await placeholder.locator('[data-aes-field="amount"]').fill("2.5");await placeholder.locator('[data-aes-action="template-confirm"]').click();
  assert.equal(await doc.locator('[data-aes-action="template-confirm"]').count(),9);assert.equal(await doc.evaluate(()=>EdgeAestheticRecord.totals(noteDraft.aesthetics,noteDraft.aesthetics.products[0].id)),2.5);
  await doc.locator('[data-aes-action="template-clear"]').click();assert.equal(await doc.locator('[data-aes-point]').count(),1,"remove draft markers preserves confirmed ones");
  await doc.locator('[data-aes-action="point-remove"]').click();assert.equal(await doc.locator('[data-aes-point]').count(),0);
  const mapClick=async(x,y)=>{const pos=await doc.locator("[data-aes-map]").evaluate((svg,xy)=>{svg.scrollIntoView({block:"center"});const p=svg.createSVGPoint();p.x=xy[0];p.y=xy[1];const q=p.matrixTransform(svg.getScreenCTM());return [q.x,q.y]},[x,y]);await doc.mouse.click(...pos)};
  await mapClick(100,60);
  let pt=doc.locator("[data-aes-point]").first(),site=pt.locator('[data-aes-field="site"]');
  assert.equal(await site.inputValue(),"Right forehead");
  await pt.locator('[data-aes-action="point-move"]').click();await mapClick(180,160);assert.equal(await site.inputValue(),"Left cheek");
  await pt.locator('[data-aes-field="y"]').fill(String(180/3.4));await pt.locator('[data-aes-field="y"]').press("Tab");assert.equal(await site.inputValue(),"Left cheek");
  await site.fill("Recorded site");await pt.locator('[data-aes-action="point-move"]').click();await mapClick(100,160);assert.equal(await site.inputValue(),"Recorded site","manual override survives relocation");
  await pt.locator('[data-aes-field="amount"]').fill("2.5");
  await doc.locator('[data-aes-action="product-add:Dermal filler"]').click();
  const filler=doc.locator("[data-aes-product]").nth(1);await filler.locator('[data-aes-field="name"]').fill("Sample filler");await filler.locator('[data-aes-field="lot"]').fill("LOT-2");await filler.locator('[data-aes-field="expiry"]').fill("2030-01-01");await filler.locator('[data-aes-field="administered"]').fill("0.4");await filler.locator('[data-aes-field="waste"]').fill("0");
  await plot("cheeks");assert.equal(await doc.locator('[data-aes-action="template-confirm"]').count(),2);await doc.locator('[data-aes-action="template-clear"]').click();assert.equal(await doc.locator('[data-aes-point]').count(),1,"filler template does not modify neurotoxin documentation");
  await doc.locator('[data-aes-action="view:Patient left"]').click();await doc.locator('[data-aes-action="point-add"]').click();pt=doc.locator("[data-aes-point]").first();site=pt.locator('[data-aes-field="site"]');assert.equal(await site.inputValue(),"","non-click Add site stays manual");await pt.locator('[data-aes-action="point-move"]').click();await mapClick(108,158);assert.equal(await site.inputValue(),"Left cheek");await site.fill("Recorded second site");await pt.locator('[data-aes-field="amount"]').fill("0.4");
  // Never infer anatomical labels from a photo with unknown crop/orientation.
  await doc.locator('[data-aes-action="view:Patient right"]').click();await doc.locator('[data-aes-upload="Patient right"]').setInputFiles({name:"fictional-background.png",mimeType:"image/png",buffer:Buffer.from(upload,"base64")});await doc.locator('[data-aes-photo="Patient right"] img').waitFor();await mapClick(172,158);pt=doc.locator("[data-aes-point]").first();assert.equal(await pt.locator('[data-aes-field="site"]').inputValue(),"");await pt.locator('[data-aes-action="point-remove"]').click();await doc.locator('[data-aes-photo="Patient right"] [data-aes-action="photo-remove"]').click();
  await doc.locator('.note-actionbar [data-action="savedraft"]').click();await flush(doc);
  let row=(await store.query("records",[["coll","notes"]])).find(r=>JSON.parse(r.data).aesthetics);assert.ok(row,"draft saved");let n=JSON.parse(row.data);assert.equal(n.aesthetics.products.length,2);assert.equal(n.aesthetics.points.length,2);assert.equal(n.aesthetics.photos.Before.data,before);assert.match(n.aesthetics.photos.After.data,/^data:image\/jpeg;base64,/);
  // Reopen the saved draft; no default clinical findings or charges are created.
  await doc.evaluate(id=>openNote(id),n.id);await doc.locator('#noteForm [data-aes-field="visit"]').waitFor();
  await doc.locator('.note-actionbar [data-action="signnote"]').click();
  await doc.locator('[name="pin"]').fill("4826");await doc.locator('[name="pin2"]').fill("4826");for(const c of await doc.locator('#modal-root input[type="checkbox"][required]').all())await c.check();
  await doc.locator('#modal-root button[type="submit"]').click();await doc.waitForFunction(()=>db.notes.some(n=>n.aesthetics&&n.signedBody));await flush(doc);
  row=(await store.query("records",[["coll","notes"]])).find(r=>JSON.parse(r.data).aesthetics);n=JSON.parse(row.data);assert.ok(n.signedBody?.aesthetics);assert.equal(n.signedBody.aesthetics.points.length,2);assert.deepEqual(n.signedBody.aesthetics.photos,n.aesthetics.photos);
  const html=await doc.evaluate(id=>noteDocument(db.notes.find(n=>n.id===id),true),n.id);assert.match(html,/Sample neurotoxin/);assert.match(html,/2.5 units/);assert.match(html,/0.4 mL/);assert.match(html,/facial injection map/);assert.match(html,/alt="Before"/);assert.match(html,/alt="After"/);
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
  iv=JSON.parse((await store.query("records",[["coll","nurseNotes"]]))[0].data);assert.equal(iv.cosign.status,"Co-signed");assert.equal(iv.cosign.byName,"Fictional Provider");
  // The organization administrator: not offered until a clinician record is marked "This clinician is me".
  const own=await as("procedure-owner");assert.equal(await own.locator('[data-iv-action="new"]').count(),0);
  await own.evaluate(()=>{db.staff.find(u=>u.id==="provider").adminLink="procedure-owner@example.invalid";save();render()});await flush(own);await own.locator('[data-iv-action="new"]').click();
  const g=(k,v)=>own.locator('[data-iv-root] [data-iv-field="'+k+'"]').first(),t=async o=>{for(const [k,v] of Object.entries(o))await g(k).fill(v)},c=async o=>{for(const [k,v] of Object.entries(o))await g(k).selectOption(v)};
  assert.equal(await g("provider").inputValue(),"provider","listed as the ordering provider");await c({type:"IV hydration",consent:"Confirmed documented",outcome:"Completed"});
  await t({orderRef:"Existing synthetic order",indication:"Synthetic indication",fluid:"Recorded fluid",orderedVolume:"Order volume",orderedRate:"Order rate",actualVolume:"Recorded volume",actualRate:"Recorded rate",access:"Peripheral",site:"Recorded site",preAssessment:"Recorded",postAssessment:"Recorded",startDate:"2026-12-30",endDate:"2026-12-30",start:"12:00",end:"13:00"});
  if(process.env.SHOTS)await own.screenshot({path:process.env.SHOTS+"/iv-admin.png"});await own.locator("[data-iv-attest]").check();await own.locator('[data-iv-action="sign"]').click();await flush(own);
  const mine=(await store.query("records",[["coll","nurseNotes"]])).map(r=>JSON.parse(r.data)).find(n=>n.time==="12:00");assert.deepEqual([mine.nurseId,mine.nurseName,mine.cosign.status],["provider","Fictional Provider","Not requested"]);
  assert.ok(!errors.length,errors.join("\n"));
  console.log("Procedure browser tests passed: dual aesthetic products, map persistence, PIN signature, IV RN → provider co-sign, access and no dispensing.");
 }finally{await browser.close();}
})().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});
