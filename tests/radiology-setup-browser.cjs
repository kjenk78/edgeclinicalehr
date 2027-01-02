// Local authenticated mock workspace; no real credentials, clinic or patient.
const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"radiology-owner@example.invalid",PORT:"18991"});
const base="http://127.0.0.1:18991";
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs");
 const c=(await loadDb({kind:"admin",uid:"owner"})).clinics[0],clinic=c.id;
 await store.commit([{coll:"records",id:"staff__radsub",fields:{coll:"staff",rid:"radsub",clinic,patient:"",data:JSON.stringify({id:"radsub",clinic,name:"Fictional Sub",role:"Subadministrator",email:"radsub@example.invalid",access:{status:"Active",grants:[],history:[]}})}},{coll:"invites",id:encodeURIComponent("radsub@example.invalid"),fields:{kind:"staff",role:"Subadministrator",clinic,recordId:"radsub"}}]);
 await import("../server.mjs");
 for(let i=0;i<40;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
 const as=async(email)=>{const context=await browser.newContext({viewport:{width:1440,height:1000}}),p=await context.newPage();await p.addInitScript(e=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e,refreshToken:"",exp:Date.now()+3600000})),email);await p.goto(base+"/app");await p.waitForFunction(()=>typeof window.db_ref==="function");return p;};
 try{
  const admin=await as("radiology-owner@example.invalid");await admin.evaluate(()=>nav("integrations"));
  const button=admin.getByRole("button",{name:"Radiology network setup",exact:true});
  await button.click();const box=admin.locator("#radiology-setup");
  const vendor=box.locator('[name="vendor"]'),account=box.locator('[name="accountId"]'),enabled=box.locator('[name="enabled"]');
  const save=box.getByRole("button",{name:"Save radiology setup"}),run=box.getByRole("button",{name:"Run synthetic interface test"});
  await vendor.waitFor();
  assert.equal(await enabled.isDisabled(),true);
  assert.equal(await run.isDisabled(),true);
  await vendor.selectOption("premier-intelerad");await account.fill("FAKE-RAD-ACCOUNT");await enabled.check();
  await box.locator('[name="stage"]').selectOption({label:"Request submitted"});
  await save.click();await box.getByText("Saved. Live radiology connection remains disabled.").waitFor();
  assert.equal(await run.isDisabled(),false);await run.click();await box.getByText("Synthetic exchange passed",{exact:true}).waitFor();
  await box.getByText("Passed: Wrong patient quarantined").waitFor();
  await box.getByText("Passed: Duplicate message quarantined").waitFor();
  await box.getByRole("button",{name:"Close",exact:true}).click();await button.click();await vendor.waitFor();
  assert.equal(await vendor.inputValue(),"premier-intelerad");assert.equal(await account.inputValue(),"FAKE-RAD-ACCOUNT");assert.equal(await enabled.isChecked(),true);
  // Toggle off; verify a disabled configuration cannot run the fixture.
  await enabled.uncheck();await save.click();await box.getByText("Saved. Live radiology connection remains disabled.").waitFor();assert.equal(await run.isDisabled(),true);
  // Switching providers clears site-specific identifiers and requires saving
  // a disabled selection before onboarding that provider.
  await vendor.selectOption("radnet-deephealth");assert.equal(await account.inputValue(),"");assert.equal(await enabled.isDisabled(),true);
  await save.click();await box.getByText("Saved. Live radiology connection remains disabled.").waitFor();assert.equal(await enabled.isDisabled(),false);
  await vendor.selectOption("other-hl7");await box.locator('[name="otherName"]').fill("Synthetic imaging center");await save.click();await box.getByText("Saved. Live radiology connection remains disabled.").waitFor();
  assert.equal(await box.locator('[name="otherName"]').inputValue(),"Synthetic imaging center");
  await box.getByRole("button",{name:"Close",exact:true}).click();
  await admin.getByRole("button",{name:"Labcorp setup",exact:true}).waitFor();
  const sub=await as("radsub@example.invalid");
  assert.equal(await sub.evaluate(()=>EdgeAuth.api("/api/radiology-setup?clinic="+clinicId).then(()=>200,e=>e.status)),403);
  assert.equal(await sub.evaluate(()=>EdgeAuth.api("/api/radiology-setup/test",{method:"POST",body:JSON.stringify({clinic:clinicId})}).then(()=>200,e=>e.status)),403);
  assert.equal(await sub.evaluate(()=>JSON.stringify(db_ref()).includes("FAKE-RAD-ACCOUNT")),false);
  assert.equal(await sub.locator("[data-radiology-setup]").count(),0);
  const denied=await fetch(base+"/api/radiology-setup?clinic="+encodeURIComponent(clinic));assert.equal(denied.ok,false);
  console.log("Radiology onboarding browser regression passed");
 }finally{await browser.close()}
 process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
