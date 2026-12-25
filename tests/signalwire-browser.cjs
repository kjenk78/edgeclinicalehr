// Fictional records, real local EHR HTTP and browser, only SignalWire network mocked.
// Run: CHROMIUM_PATH=/usr/bin/chromium node tests/signalwire-browser.cjs
const {chromium}=require("playwright"),assert=require("node:assert/strict"),{createHmac}=require("node:crypto");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"sms-test@example.invalid",PORT:"18937",SIGNALWIRE_SPACE:"fictional.signalwire.com",SIGNALWIRE_PROJECT_ID:"12345678-abcd-1234-abcd-123456789abc",SIGNALWIRE_API_TOKEN:"fake",SIGNALWIRE_SIGNING_KEY:"fake-signing",SIGNALWIRE_FROM:"+16155550100",SIGNALWIRE_TEST_TO:"+16155550101",SIGNALWIRE_BRAND:"Fictional Clinic",SIGNALWIRE_HELP_PHONE:"+16155550109",SIGNALWIRE_MODE:"live",SIGNALWIRE_LIVE_APPROVED:"true",SIGNALWIRE_REPLY_BODY_APPROVED:"true"});
delete process.env.EDGE_SMS;
const base="http://127.0.0.1:18937";
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs");
 const db=await loadDb({kind:"admin",uid:"owner"}),clinic=db.clinics[0].id;
 process.env.SIGNALWIRE_CLINIC_ID=clinic;
 await store.commit([{coll:"records",id:"patients__p-sms",fields:{coll:"patients",clinic,patient:"p-sms",rid:"p-sms",data:JSON.stringify({id:"p-sms",clinic,name:"Fictional SMS Patient",phone:"+16155550108",smsConsent:"Yes",dob:"1990-01-01"})}}]);
 let sends=0;
 const realFetch=global.fetch;global.fetch=async(url,opt)=>{
   if(String(url).startsWith("https://fictional.signalwire.com/")){sends++;assert.match(opt.body.get("Body"),/Please call/);return new Response(JSON.stringify({sid:"SMfictional-123456789",status:"queued"}),{status:201})}
   return realFetch(url,opt);
 };
 await import("../server.mjs");
 for(let i=0;i<30;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const cb={AccountSid:process.env.SIGNALWIRE_PROJECT_ID,From:"+16155550108",To:process.env.SIGNALWIRE_FROM,MessageSid:"SMreply-fictional-123",Body:"<img src=x onerror=alert(1)> fictional reply"};
 const sig=createHmac("sha1",process.env.SIGNALWIRE_SIGNING_KEY).update("https://edgeclinicalehr.com/api/sms/signalwire/inbound"+Object.keys(cb).sort().map(k=>k+cb[k]).join("")).digest("base64");
 async function postCallback(signature){return fetch(base+"/api/sms/signalwire/inbound",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded","X-SignalWire-Signature":signature},body:new URLSearchParams(cb)})}
 assert.equal((await postCallback("invalid")).status,403);assert.equal((await postCallback(sig)).status,200);
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
 try{
   const page=await browser.newPage({viewport:{width:1440,height:1000}});
   const errors=[];page.on("pageerror",e=>errors.push(e.message));
   await page.addInitScript(()=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:sms-test@example.invalid",refreshToken:"",exp:Date.now()+3600000})));
   await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");
   await page.evaluate(()=>nav("settings"));
   // Settings panels are collapsed by default in the redesigned workspace.
   const smsPanel=page.locator('[data-action="fold:sms"]');
   if(await smsPanel.getAttribute("aria-expanded")!=="true")await smsPanel.click();
   await page.getByRole("button",{name:"Reply inbox & delivery"}).click();
   const dialog=page.getByRole("dialog",{name:"SMS reply inbox"});await dialog.waitFor();
   assert.ok(await dialog.getByText("fictional reply",{exact:false}).isVisible());assert.equal(await dialog.locator("img[src=x]").count(),0);
   await dialog.getByRole("button",{name:"Mark reviewed"}).click();
   await dialog.getByText("Texting paused · Reviewed",{exact:false}).waitFor();
   await dialog.getByRole("button",{name:"Review renewed consent"}).click();
   const resume=page.getByRole("dialog",{name:"Review renewed SMS consent"});
   await resume.locator("[name=evidence]").fill("Verified in person and carrier status checked");
   await resume.locator("[name=confirmed]").check();await resume.locator("[name=carrierConfirmed]").check();
   await resume.getByRole("button",{name:"Resolve this hold"}).click();
   await dialog.getByText("No hold for this reply",{exact:false}).waitFor();
   await dialog.getByRole("button",{name:"Close",exact:true}).first().click();
   await page.getByRole("button",{name:"Check connection",exact:true}).click();
   await page.getByRole("button",{name:"Send administrative text"}).click();
   const send=page.getByRole("dialog",{name:"Send administrative text"});
   await send.locator("[name=patient]").selectOption("p-sms");
   await send.locator("[name=confirmed]").check();
   await send.getByRole("button",{name:"Send text",exact:true}).click();
   await page.getByText("Text accepted (queued). Check carrier delivery.",{exact:true}).waitFor();
   assert.equal(sends,1);
   assert.deepEqual(errors,[]);
   console.log("SignalWire browser: signature rejection, inbox escaping, review, consent and administrative send passed.");
 }finally{await browser.close()}
})().then(()=>process.exit(0),e=>{console.error(e);process.exit(1)});
