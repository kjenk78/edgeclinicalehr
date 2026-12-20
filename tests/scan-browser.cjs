// Run with local EDGE_STORE=memory EDGE_AUTH=mock OWNER_EMAIL=scan-test@example.invalid.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.TEST_URL||'http://127.0.0.1:18888';
const auth={Authorization:'Bearer mock:scan-test@example.invalid','Content-Type':'application/json'};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO9ZxFAAAAAASUVORK5CYII=','base64');
(async()=>{
 const response=await fetch(base+'/api/session',{headers:auth});const {db}=await response.json();
 const clinic=db.clinics[0].id;
 const seed=await fetch(base+'/api/records',{method:"POST",headers:auth,body:JSON.stringify({upserts:[{coll:"patients",item:{id:"scan-patient",clinic,name:"Fictional Scan Patient",dob:"1980-01-01",sex:"Female",phone:"5550000000",email:"",ins:"Cash",dx:[],docs:[],medications:[],vaccines:[],intakes:[]}}],deletes:[]})});
 assert.ok(seed.ok,await seed.text());
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:1280,height:950}});page.on("pageerror",e=>console.error("PAGE",e.message));
  await page.addInitScript(()=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:scan-test@example.invalid",refreshToken:"",exp:Date.now()+3600000})));
  await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");
  await page.locator('[data-action="nav:patients"]').click();
  await page.locator('[data-action="openchart:scan-patient"]').first().click();
  // Chart group may be named Documents or Records; use known chart navigation state.
  await page.evaluate(()=>{chartTab="Documents";chartSub="";render()});
  await page.getByRole("button",{name:"Scan document",exact:true}).waitFor();
  await page.getByRole("button",{name:"Scan document",exact:true}).click();
  await page.locator("#edge-scan-category").waitFor();
  assert.equal(await page.locator("#edge-scan-category").inputValue(),"");
  await page.waitForFunction(()=>document.getElementById("edge-scan-message")?.textContent.includes("Choose the document type"));
  assert.ok(await page.locator("#edge-scan-pick").isDisabled());
  const categories=await page.locator("#edge-scan-category option").allTextContents();
  assert.equal(categories.length,10);assert.ok(categories.includes("Referral Document"));
  await page.locator("#edge-scan-category").selectOption("Referral Document");
  assert.equal(await page.locator("#edge-scan-pick").isDisabled(),false);
  await page.locator("#edge-scan-input").setInputFiles({name:"fictional.png",mimeType:"image/png",buffer:png});
  await page.getByAltText("Scanned page 1").waitFor();
  await page.locator("#edge-scan-confirm").check();
  await page.locator("#edge-scan-save").click();
  await page.getByText("Final file to save").waitFor();
  assert.ok(await page.locator("#edge-scan-save").isDisabled());
  await page.locator("#edge-scan-confirm").check();
  await page.locator("#edge-scan-save").click();
  await page.getByText(/Referral Document scan/).waitFor();
  const list=await (await fetch(base+"/api/scans/list?"+new URLSearchParams({clinic,patient:"scan-patient"}),{headers:auth})).json();
  assert.equal(list.docs[0].category,"Referral Document");
  await page.getByRole("button",{name:"Scan ID",exact:true}).click();
  assert.equal(await page.locator("#edge-scan-category").inputValue(),"Identification");
  assert.ok(await page.locator("#edge-scan-category").isDisabled());
  await page.getByRole("button",{name:"Close",exact:true}).last().click();
  await page.getByRole("button",{name:"Scan insurance card",exact:true}).click();
  assert.equal(await page.locator("#edge-scan-category").inputValue(),"Insurance Card");
  assert.ok(await page.locator("#edge-scan-category").isDisabled());
  console.log("PASS: document menu, label gating, preview, final confirmation, server save, ID and insurance presets.");
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
