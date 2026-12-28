// Real local server and browser; no actual Quest Diagnostics or patient data.
const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"lab-owner@example.invalid",PORT:"18989"});
const base="http://127.0.0.1:18989";
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs");
 const c=(await loadDb({kind:"admin",uid:"owner"})).clinics[0],clinic=c.id;
 await store.commit([{coll:"records",id:"staff__sub",fields:{coll:"staff",rid:"sub",clinic,patient:"",data:JSON.stringify({id:"sub",clinic,name:"Fictional Sub",role:"Subadministrator",email:"sub@example.invalid",access:{status:"Active",grants:[],history:[]}})}},{coll:"invites",id:encodeURIComponent("sub@example.invalid"),fields:{kind:"staff",role:"Subadministrator",clinic,recordId:"sub"}}]);
 await import("../server.mjs");
 for(let i=0;i<40;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
 const as=async(email)=>{const context=await browser.newContext({viewport:{width:1440,height:1000}}),p=await context.newPage();await p.addInitScript(e=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e,refreshToken:"",exp:Date.now()+3600000})),email);await p.goto(base+"/app");await p.waitForFunction(()=>typeof window.db_ref==="function");return p;};
 try{
  const admin=await as("lab-owner@example.invalid");await admin.evaluate(()=>nav("integrations"));
  await admin.getByRole("button",{name:"Quest Diagnostics setup",exact:true}).click();const box=admin.locator("#quest-setup");await box.locator('[name="accountNumber"]').waitFor();
  await box.locator('[name="accountNumber"]').fill("TEST-QUEST-001");
  await box.locator('[name="accountZip"]').fill("12345");
  await box.locator('[name="requestId"]').fill("TEST-REQ");
  await box.locator('[name="vendorId"]').fill("FAKE-VENDOR");
  await box.locator('[name="stage"]').selectOption({label:"Request submitted"});
  await box.getByRole("button",{name:"Save Quest Diagnostics setup"}).click();
  await box.getByText("Saved. Live Quest Diagnostics connection remains disabled.").waitFor();
  await box.getByRole("button",{name:"Close",exact:true}).click();await admin.getByRole("button",{name:"Quest Diagnostics setup",exact:true}).click();await box.locator('[name="accountNumber"]').waitFor();
  assert.equal(await box.locator('[name="accountNumber"]').inputValue(),"TEST-QUEST-001");
  assert.equal(await box.locator('[name="vendorId"]').inputValue(),"FAKE-VENDOR");
  assert.equal(await box.locator('[name="accountZip"]').inputValue(),"12345");
  assert.equal(await box.locator('[name="requestId"]').inputValue(),"TEST-REQ");
  await box.getByRole("button",{name:"Close",exact:true}).click();
  await admin.getByRole("button",{name:"Labcorp setup",exact:true}).click();
  await admin.locator("#labcorp-setup [name=accountNumber]").waitFor();
  assert.equal(await admin.locator("#labcorp-setup [name=accountNumber]").inputValue(),"");
  const sub=await as("sub@example.invalid");assert.equal(await sub.evaluate(()=>EdgeAuth.api("/api/quest-setup?clinic="+clinicId).then(()=>200,e=>e.status)),403);
  assert.equal(await sub.evaluate(()=>JSON.stringify(db_ref()).includes("TEST-QUEST-001")),false);
  assert.equal(await sub.locator("[data-quest-setup]").count(),0);
  console.log("Quest Diagnostics onboarding browser regression passed");
 }finally{await browser.close()}
 process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
