// Actual /app + /sign browser flow. Local mock authentication, fictional patients only; no mail/text sent.
const {chromium}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"aesthetic-owner@example.invalid",PORT:"18983",SITE_URL:"http://127.0.0.1:18983"});
const base=process.env.SITE_URL;
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs");
 const clinic=(await loadDb({kind:"admin",uid:"owner"})).clinics[0].id;
 const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic:x.clinic,patient:coll==="patients"?x.id:x.patient||"",data:JSON.stringify(x)}});
 const staff=(id,role)=>[rec("staff",{id,clinic,name:"Fictional "+id,role,email:id+"@example.invalid",access:{status:"Active",grants:[]}}),{coll:"invites",id:encodeURIComponent(id+"@example.invalid"),fields:{kind:"staff",role,clinic,recordId:id}}];
 const p1={id:"p1",clinic,name:"Sample Patient",dob:"1990-01-01",ins:"Self pay",status:"Active",dx:[],medications:[]};
 await store.commit([...staff("provider","Clinician"),...staff("desk","Front desk"),rec("patients",p1)]);
 await import("../server.mjs");
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]}),errors=[];
 const page=async(user,width=1400,height=1000)=>{const p=await (await browser.newContext({viewport:{width,height}})).newPage();p.on("pageerror",e=>errors.push(e.message));if(user){await p.addInitScript(e=>window===window.top&&sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e+"@example.invalid",refreshToken:"",exp:Date.now()+3600000})),user);await p.goto(base+"/app");await p.waitForFunction(()=>typeof window.db_ref==="function")}return p};
 const flush=p=>p.evaluate(()=>EdgeSync.flushConfirmed()), shot=async(p,name)=>{if(process.env.CONSENT_SCREENSHOTS){fs.mkdirSync(process.env.CONSENT_SCREENSHOTS,{recursive:true});await p.screenshot({path:process.env.CONSENT_SCREENSHOTS+"/"+name+".png",fullPage:true})}};
 const rows=async(coll)=> (await store.query("records",[["coll",coll]])).map(r=>JSON.parse(r.data));
 try{
   const admin=await page("aesthetic-owner");await admin.evaluate(()=>nav("forms"));await admin.getByRole("button",{name:"Add aesthetics consents"}).click();await flush(admin);
   const forms=(await rows("formTemplates")).filter(x=>x.aestheticConsent);assert.equal(forms.length,7);assert.ok(forms.every(f=>f.clinic===clinic&&f.packet===false));await shot(admin,"aesthetics-consent-library");
   const key=k=>forms.find(f=>f.aestheticConsent===k).id;
   const doc=await page("provider");await doc.evaluate(()=>{chart("p1");chartTab="Documents";chartSub="";render()});await doc.getByRole("button",{name:"Send forms to sign",exact:true}).click();
   const pick=async(k)=>{const id=key(k);await doc.locator('[name="f_'+id+'"]').check();return 'aes_'+id+'_'};
   const fill=async(prefix,k,v)=>doc.locator('[name="'+prefix+k+'"]').fill(v);
   const selectForm=async(prefix)=>{await doc.locator('[name="'+prefix+'confirmed"]').check();await doc.locator('[name="delivery"]').selectOption("none")};
   let prefix=await pick("filler");
   await fill(prefix,"date","2026-12-31");await fill(prefix,"product","Fictional HA filler");await fill(prefix,"area","Fictional cheek area");await fill(prefix,"discussion","Fictional visit: discussed alternatives, expected benefits and individualized risks.");await selectForm(prefix);
   await shot(doc,"aesthetics-clinician-consent-setup");
   await doc.locator('#modal-root button[type="submit"]').click();await flush(doc);
   const request=(await rows("signRequests")).find(r=>r.aestheticConsent==="filler");assert.ok(request);assert.match(request.body,/Fictional HA filler/);assert.match(request.body,/Fictional provider/);
   // Front-desk does not see new consent preparation controls, but may assist signing.
   const desk=await page("desk");await desk.evaluate(()=>{chart("p1");sendFormsForm("p1")});assert.equal(await desk.locator('[name="f_'+key("filler")+'"]').count(),0);await desk.evaluate(()=>close());
   // Create a separate optional marketing authorization through the same staff UI.
   await doc.getByRole("button",{name:"Send forms to sign",exact:true}).click();prefix=await pick("marketing");
   for(const [k,v] of Object.entries({images:"Fictional sample image",discloser:"Fictional clinic",recipients:"Fictional clinic website visitors",purpose:"Example treatment photographs",expiration:"2027-12-31",revocation:"Fictional Privacy Officer, sample address",remuneration:"No third-party remuneration"}))await fill(prefix,k,v);
   await selectForm(prefix);await doc.locator('#modal-root button[type="submit"]').click();await flush(doc);
   const marketing=(await rows("signRequests")).find(r=>r.aestheticConsent==="marketing");assert.ok(marketing);
   // Existing link button creates a scoped, expiring DOB-gated link; no external send.
   await doc.locator('[data-action="esignlink:p1"]').click();
   await doc.locator("#esignLinkUrl").waitFor();const url=await doc.locator("#esignLinkUrl").inputValue();
   const patient=await page(null,430,900);await patient.goto(url);assert.equal(await patient.getByText(/Fictional HA filler/).count(),0);
   await patient.locator("#dob").fill("1990-01-01");await patient.locator("#dobBtn").click();await patient.getByRole("heading",{name:"Aesthetics – Dermal filler consent"}).waitFor();
   assert.match(await patient.locator(".doc").innerText(),/vision loss\/blindness or stroke/);
   await shot(patient,"aesthetics-patient-filler-consent");
   for(const k of ["aes_understood","aes_voluntary"])await patient.locator('[data-ff="'+k+'"]').check();
   const pad=patient.locator("#pad");await pad.scrollIntoViewIfNeeded();const b=await pad.boundingBox();await patient.mouse.move(b.x+10,b.y+20);await patient.mouse.down();await patient.mouse.move(b.x+120,b.y+55,{steps:12});await patient.mouse.move(b.x+180,b.y+15,{steps:8});await patient.mouse.up();await patient.locator("#agree").check();await patient.locator("#signBtn").click();
   await patient.getByRole("heading",{name:"Aesthetics – OPTIONAL photo marketing authorization"}).waitFor();await shot(patient,"aesthetics-optional-marketing-consent");
   await patient.locator("#skipOptional").click();await patient.locator("#skipOptional").waitFor({state:"detached"});
   const signed=(await rows("signedForms")).filter(r=>r.patient==="p1");assert.equal(signed.length,1);assert.equal(signed[0].body,request.body);assert.equal(signed[0].responses.aes_voluntary,true);
   assert.equal((await rows("signRequests")).find(r=>r.id===marketing.id).declinedOptional,true);
   // Fresh chart loads immutable signed form in the existing Documents section.
   await doc.reload();await doc.waitForFunction(()=>typeof window.db_ref==="function");await doc.evaluate(()=>{chart("p1");chartTab="Documents";chartSub="";render()});
   const signedDoc=doc.locator('[data-action="esignview:'+signed[0].id+'"]').first();await signedDoc.click();assert.match(await doc.locator("#modal-root").innerText(),/Fictional HA filler/);assert.match(await doc.locator("#modal-root").innerText(),/Sample Patient/);
   assert.deepEqual(errors,[]);console.log("Aesthetics consent template, clinician request, DOB link, signature, optional decline and signed chart browser flow passed.");
 }finally{await browser.close();process.exitCode=0;setTimeout(()=>process.exit(process.exitCode),100);}
})().catch(e=>{console.error(e);process.exitCode=1;setTimeout(()=>process.exit(1),100)});
