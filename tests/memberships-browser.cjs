// Exercise the actual settings, billing, enrollment and ledger workflow with fictional data.
const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"membership-owner@example.invalid",PORT:"18996"});
const base="http://127.0.0.1:18996";
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),c=(await loadDb({kind:"admin",uid:"o"})).clinics[0],clinic=c.id;
 const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic:coll==="clinics"?x.id:clinic,patient:coll==="patients"?x.id:x.patient||"",data:JSON.stringify(x)}});
 await store.commit([rec("patients",{id:"membership-fixture",clinic,name:"Fictional Membership Patient",dob:"1980-01-01",ins:"Self pay",status:"Active",dx:[],medications:[],docs:[]})]);
 await import("../server.mjs");for(let i=0;i<40;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
 try{
  const page=await browser.newPage({viewport:{width:1280,height:950}}),errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.addInitScript(()=>window===window.top&&sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:membership-owner@example.invalid",refreshToken:"",exp:Date.now()+3600000})));
  await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");
  const root=page.locator("#modal-root"),btn=(name)=>root.getByRole("button",{name,exact:true});
  const status=page.waitForResponse(r=>r.url().includes("/api/memberships/status"));
  await page.evaluate(()=>ledgerGo("membership-fixture"));await status;
  assert.equal(await page.getByRole("button",{name:"Manage memberships",exact:true}).count(),0);
  await page.evaluate(()=>nav("settings"));
  await page.getByRole("button",{name:"Membership settings",exact:true}).click();
  await root.locator('[name="enabled"]').check();
  await btn("Save clinic preferences").click();
  await btn("New plan").click();
  await root.locator('[name="name"]').fill("Wellness membership");
  await root.locator('[name="amount"]').fill("59.00");
  await root.locator('[name="benefits"]').fill("One wellness visit each month");
  await btn("Save").click();
  await root.getByText("Wellness membership",{exact:true}).waitFor();
  await btn("Enroll patient").click();
  await root.locator('[name="patient"]').selectOption("membership-fixture");
  await root.locator('[name="plan"]').selectOption({index:1});
  await root.locator('[name="confirmed"]').check();
  await btn("Save").click();
  await btn("Post dues").click();
  await root.locator('[name="confirmed"]').check();
  await btn("Save").click();
  await root.getByText(/Membership period recorded/).waitFor();
  await page.evaluate(()=>{close();ledgerGo("membership-fixture")});
  await page.getByText(/Membership dues · Wellness membership/).waitFor();
  const charges=await store.query("records",[["coll","patientCharges"],["clinic",clinic],["patient","membership-fixture"]]);
  assert.equal(charges.length,1);assert.equal(JSON.parse(charges[0].data).amount,5900);
  await page.getByRole("button",{name:"Manage memberships",exact:true}).click();
  await btn("Pause").click();
  await root.locator('[name="reason"]').fill("Requested by member");
  await root.locator('[name="confirmed"]').check();
  await btn("Save").click();
  await root.getByText("Paused",{exact:true}).waitFor();
  await btn("Cancel").click();
  await root.locator('[name="reason"]').fill("Requested cancellation");
  await root.locator('[name="confirmed"]').check();
  await btn("Save").click();
  await root.getByText("Cancelled",{exact:true}).waitFor();
  assert.equal((await store.query("records",[["coll","patientCharges"],["patient","membership-fixture"]])).length,1);
  await page.evaluate(()=>{close();nav("settings")});
  await page.getByRole("button",{name:"Membership settings",exact:true}).click();
  await root.getByText(/Clinic preferences/).click();
  await root.locator('[name="enabled"]').uncheck();
  await btn("Save clinic preferences").click();
  await root.getByText(/Memberships are disabled/).waitFor();
  await page.evaluate(()=>{close();ledgerGo("membership-fixture")});
  await page.waitForTimeout(300);
  assert.equal(await page.getByRole("button",{name:"Manage memberships",exact:true}).count(),0);
  await page.getByText(/Membership dues · Wellness membership/).waitFor();
  assert.deepEqual(errors,[]);
  console.log("PASS: membership off by default, settings, plan, enrollment, dues, ledger, pause, cancellation and disable.");
 }finally{await browser.close()}
 process.exit(0)
})().catch(e=>{console.error(e);process.exit(1)});
