// Outbound fax end to end; fictional records, the real local server and browser, only SignalWire is pretend.
// Run: node tests/fax-browser.cjs (requires Playwright, Chromium and pdftotext).
const {chromium}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{execFileSync}=require("node:child_process");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"fax-test@example.invalid",PORT:"18951",SIGNALWIRE_SPACE:"fictional.signalwire.com",SIGNALWIRE_PROJECT_ID:"12345678-abcd-1234-abcd-123456789abc",SIGNALWIRE_API_TOKEN:"FAKE",SIGNALWIRE_SIGNING_KEY:"FAKE_KEY",SIGNALWIRE_FROM:"+16155550100",SIGNALWIRE_FAX_TEST_TO:"+16155550999",EDGE_FAX_MODE:"live",EDGE_FAX_BAA_CONFIRMED:"true"});delete process.env.EDGE_SMS;
const base="http://127.0.0.1:18951",tmp=fs.mkdtempSync(path.join(os.tmpdir(),"fax-"));
const pdfText=(b,...a)=>{const f=path.join(tmp,"x.pdf");fs.writeFileSync(f,b);return execFileSync("pdftotext",[...a,f,"-"]).toString()};
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs");const clinic=(await loadDb({kind:"admin",uid:"owner"})).clinics[0].id;process.env.SIGNALWIRE_CLINIC_ID=clinic;
 const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic,patient:coll==="patients"?x.id:x.patient||"",data:JSON.stringify(x)}});
 const c=JSON.parse((await store.get("records","clinics__"+clinic)).data);
 await store.commit([rec("clinics",{...c,name:"Fictional Site",address:"123 Fake Street, Nashville, TN 37201",phone:"615-555-0100"}),rec("patients",{id:"fp1",clinic,name:"Zebulon Private",dob:"1980-01-01",ins:"Self pay",dx:[["E11.9","Type 2 diabetes without complications"]],allergies:"Penicillin",meds:[],vaccines:[],medications:[{id:"m1",name:"Fictionalol",strength:"5 mg",dose:"1 tablet",route:"Oral",frequency:"Daily",indication:"Test",status:"Active",start:"2026-01-02"}],pcp:{name:"Dr. Primary",practice:"Fictional Primary Care",fax:"615-555-0142"}}),
  rec("notes",{id:"fn1",clinic,patient:"fp1",date:"2026-12-20",provider:"Test Provider",type:"Follow-up",specialty:"Primary care",status:"Draft",dx:[["E11.9","Type 2 diabetes without complications"]],addenda:[],supervisorSignatures:[],reviewRequests:[],chief:"Back pain",history:"Pain for \u2265 2 weeks. Second sentence here.\n- First bullet\n- Second bullet",a:"Fictional assessment text",p:"Fictional plan text with return in 4 weeks",painAssessment:[{view:"front",x:60,y:70,loc:"Right shoulder",score:"3"}]})]);
 let sends=[];const real=global.fetch;global.fetch=async(u,o)=>{if(String(u).startsWith("https://fictional.signalwire.com/")){if(o?.method==="POST"){sends.push(o.body);return new Response(JSON.stringify({sid:"FXfictional-12345",status:"queued"}),{status:201})}return new Response(JSON.stringify({sid:"FXfictional-12345",status:"processing"}))}return real(u,o)};
 await import("../server.mjs");for(let i=0;i<40;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
 try{
  const page=await browser.newPage({viewport:{width:1280,height:1000}}),errors=[];page.on("pageerror",e=>errors.push(e.message));const shot=async n=>{if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+"/"+n+".png"})};
  await page.addInitScript(()=>window===window.top&&sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:fax-test@example.invalid",refreshToken:"",exp:Date.now()+3600000})));
  await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");
  // The administrator turns this clinic on; before that, charts have no fax buttons.
  assert.equal(await page.evaluate(()=>EdgeFax.button("fp1")),"");await page.evaluate(id=>siteManageForm(id),clinic);await page.getByText("Outbound fax",{exact:true}).waitFor();await shot("fax-site-row");
  const row=page.locator(".site-row",{hasText:"Outbound fax"});assert.match(await row.innerText(),/Off/);await row.getByRole("button",{name:"Settings"}).click();await page.locator("[data-fax-switch]").click();await page.getByText("Check the confirmation box first.").waitFor();
  await page.locator('[data-fax-site-form] [name="confirmed"]').check();await shot("fax-site-off");await page.locator('[data-fax-switch="on"]').click();await page.locator('[data-fax-switch="off"]').waitFor();await page.getByText("Faxing is now on for this clinic.",{exact:false}).waitFor();await shot("fax-site-on");
  await page.locator('[data-fax-switch="off"]').click();await page.locator('[data-fax-switch="on"]').waitFor();assert.equal(await page.evaluate(()=>EdgeFax.button("fp1")),"");await page.locator('[data-fax-site-form] [name="confirmed"]').check();await page.locator('[data-fax-switch="on"]').click();await page.locator('[data-fax-switch="off"]').waitFor();
  await page.reload();await page.waitForFunction(()=>typeof window.db_ref==="function");assert.match(await page.evaluate(()=>EdgeFax.button("fp1")),/Fax records/);
  // Give the note a real pain location, then sign it the normal way.
  await page.evaluate(()=>openClinicalEncounter(scoped("notes").find(n=>n.id==="fn1")));await page.evaluate(()=>ceStart("pain"));await page.locator("#cePainRegion").selectOption("Right shoulder");await page.locator('[data-ce-pain="score"]').selectOption("3");await page.locator("#modal-root button[type=submit]").click();await page.locator("#ceRoot").waitFor({state:"detached"});
  await page.evaluate(()=>saveNote("Signed"));await page.waitForFunction(()=>!!db.notes.find(n=>n.id==="fn1")?.signedBody);await page.evaluate(()=>EdgeSync.flushConfirmed());
  await page.evaluate(()=>modal("Encounter record",encounterRecordContent(db.notes.find(n=>n.id==="fn1")),"","",true));await page.getByRole("button",{name:"Fax note",exact:true}).first().waitFor();
  // Every print and share spot leads to the same fax window.
  const win=page.locator("#edge-fax"),shut=async()=>{await win.locator('[name="recipient"]').waitFor();const n=await win.locator('[name="note"]:checked').count();await win.getByRole("button",{name:"Close",exact:true}).click();await win.waitFor({state:"detached"});return n},root=page.locator("#modal-root");
  await page.evaluate(()=>{close();chart("fp1")});await page.locator(".more-menu > summary").first().click();await shot("fax-menu");await page.locator(".more-pop").getByRole("button",{name:"Fax records",exact:true}).click();assert.equal(await shut(),0);
  await page.evaluate(()=>modal("Print & share records",chartPrintPanel(P("fp1")),"","Close",true));await shot("fax-panel");await root.getByRole("button",{name:"Fax records",exact:true}).click();assert.equal(await root.locator("*").count(),0);assert.equal(await shut(),0);
  await page.evaluate(()=>chartPrintPick("fp1"));await root.getByRole("button",{name:"Fax selected",exact:true}).click();assert.equal(await win.count(),0,"a note must be chosen first");await root.locator('[name="note"]').first().check();await root.getByRole("button",{name:"Fax selected",exact:true}).click();assert.equal(await shut(),1);
  await page.evaluate(()=>recordReleaseForm("fp1"));await root.getByRole("button",{name:"Fax records",exact:true}).click();assert.equal(await shut(),0);
  await page.evaluate(()=>{close();EdgeFax.open("fp1","fn1")});const fx=page.locator("#edge-fax"),f=n=>fx.locator('[name="'+n+'"]');await f("recipient").waitFor();
  assert.equal(await f("cover").isChecked(),true,"cover page is on by default");assert.equal(await f("note").isChecked(),true);
  await fx.getByRole("button",{name:"Use primary care",exact:false}).click();assert.equal(await f("to").inputValue(),"615-555-0142");assert.equal(await f("confirmTo").inputValue(),"");
  const go=fx.locator("[data-fx-go]");await go.click();await fx.getByText("The two fax numbers don\u2019t match.").waitFor();await f("confirmTo").fill("6155550142");await go.click();await fx.getByText("Check the confirmation box",{exact:false}).waitFor();
  await fx.locator('[name="rec"][value="meds"]').check();await fx.locator('[name="rec"][value="history"]').check();await f("message").fill("Please confirm receipt by phone.");await shot("fax-form");await f("verified").check();await go.click();
  await fx.locator("iframe").waitFor({timeout:20000});const pdf=Buffer.from(await page.evaluate(async()=>{const b=await (await fetch(document.querySelector("#edge-fax iframe").src)).arrayBuffer();let s="";new Uint8Array(b).forEach(x=>s+=String.fromCharCode(x));return btoa(s)}),"base64");
  if(process.env.SHOTS)fs.writeFileSync(process.env.SHOTS+"/fax.pdf",pdf);
  const cover=pdfText(pdf,"-l","1"),rest=pdfText(pdf,"-f","2");
  for(const x of ["Fictional Site","615-555-0100","Dr. Primary","Fictional Primary Care","(615) 555-0142","Medication list","Visit notes (1)","HIPAA","Please confirm receipt"])assert.ok(cover.includes(x),"cover: "+x);
  for(const x of ["Zebulon","Private","1980","E11.9","Fictionalol","Penicillin"])assert.equal(cover.includes(x),false,"cover must not show "+x);
  assert.equal(cover.includes("@"),false,"no login email on the cover");
  // Every word of the printed note is in the fax.
  const words=await page.evaluate(()=>{const h=document.createElement("div");h.innerHTML=noteDocument(db.notes.find(n=>n.id==="fn1"),true);h.querySelectorAll(".doc-letterhead,.doc-footer,svg,.doc-section-title>span").forEach(x=>x.remove());const w=document.createTreeWalker(h,4),o=[];while(w.nextNode())o.push(w.currentNode.nodeValue);return o.join(" ")});
  const norm=t=>t.replace(/\u2265/g,">=").replace(/[\s\u00a0]+/g," "),have=new Set(norm(rest).split(" ")),missing=norm(words).split(" ").filter(w=>w&&!have.has(w)&&!norm(rest).replace(/ /g,"").includes(w));assert.deepEqual(missing,[],"text missing from the fax");
  assert.ok(execFileSync("pdfimages",["-list",path.join(tmp,"x.pdf")]).toString().split("\n").length>3,"pain picture included");
  assert.match(rest,/Fictionalol/);assert.match(rest,/Page 2 of/);await shot("fax-preview");
  assert.equal(sends.length,0,"nothing is sent before the last step");await fx.locator("[data-fx-back]").click();assert.equal(await f("recipient").inputValue(),"Dr. Primary");
  await f("cover").uncheck();assert.equal(await fx.locator("[data-fx-message]").isVisible(),false);await go.click();await fx.getByText("(no cover page)",{exact:false}).waitFor();await go.click();
  await fx.getByText("Fax queued.",{exact:false}).waitFor();assert.equal(sends.length,1);await fx.locator("[data-fx-log]").getByText("Dr. Primary, Fictional Primary Care").waitFor();await shot("fax-history");
  // SignalWire downloads the document from the one-fax address; it has no cover page.
  const u=new URL(sends[0].get("MediaUrl")),r=await real(base+u.pathname);assert.equal(r.status,200);assert.equal(r.headers.get("content-type"),"application/pdf");assert.equal(r.headers.get("cache-control"),"no-store");
  const sent=pdfText(Buffer.from(await r.arrayBuffer()));assert.equal(sent.includes("HIPAA"),false);assert.match(sent,/Page 1 of/);assert.equal((await real(base+u.pathname.replace(/.{8}\.pdf$/,"AAAAAAAA.pdf"))).status,404);
  assert.equal((await real(base+"/api/fax/log?clinic="+clinic+"&patient=fp1")).status,401);assert.equal((await real(base+"/api/fax/signalwire/status",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:"FaxStatus=delivered"})).status,403);
  await fx.getByRole("button",{name:"Close",exact:true}).click();assert.deepEqual(errors,[]);console.log("Outbound fax browser test passed");
 }finally{await browser.close();fs.rmSync(tmp,{recursive:true,force:true})}
 process.exit(process.exitCode||0);
})().catch(e=>{console.error(e);process.exit(1)});
