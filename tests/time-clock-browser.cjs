// Time clock: setup, the shared page with PIN and photo, the EHR page, a correction and the hours report. Made-up people.
const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"tc-owner@example.invalid",PORT:"18951"});const base="http://127.0.0.1:18951";
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),{addDays,localDay}=await import("../lib/time-rules.mjs"),c=(await loadDb({kind:"admin",uid:"o"})).clinics[0],clinic=c.id;c.name="Riverbend Family Clinic";
 const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic,patient:"",data:JSON.stringify({clinic,...x})}});
 const staff=(id,name,role,access={})=>[rec("staff",{id,name,role,email:id+"@example.invalid",access:{status:"Active",grants:[],history:[],...access}}),{coll:"invites",id:encodeURIComponent(id+"@example.invalid"),fields:{kind:"staff",role,clinic,recordId:id}}];
 await store.commit([rec("clinics",c),...staff("nina","Nina Hart, RN","Nurse"),...staff("nora","Nora Hale","Front desk"),...staff("omar","Omar Diaz","Billing"),...staff("sam","Sam Reyes","Subadministrator",{reportAccess:{view:["schedule"],export:["schedule"]}})]);
 await import("../server.mjs");for(let i=0;i<40;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"]}),errors=[];
 const as=async email=>{const p=await (await browser.newContext({viewport:{width:1280,height:950},permissions:["camera"]})).newPage();p.on("pageerror",e=>errors.push(e.message));p.on("dialog",d=>d.accept());await p.addInitScript(e=>window===window.top&&sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e,refreshToken:"",exp:Date.now()+3600000})),email);await p.goto(base+"/app");await p.waitForFunction(()=>typeof window.db_ref==="function");return p};
 const shot=async(p,n,o={})=>{if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+"/tc-"+n+".png",...o})},m=p=>p.locator("#modal-root .modal"),btn=(p,n)=>p.getByRole("button",{name:n,exact:true});
 try{
  const nina=await as("nina@example.invalid"),sam=await as("sam@example.invalid");
  // Off: nothing in the menu, no report.
  assert.equal(await nina.locator('[data-action="nav:timeclock"]').count(),0);assert.equal(await sam.evaluate(()=>extraReportTypes().includes("timeclock")),false);
  // Setup.
  await sam.evaluate(()=>nav("settings"));await btn(sam,"Time clock settings").click();await btn(sam,"Turn on").click();await sam.getByText("The time clock is on. Check the rules",{exact:false}).first().waitFor();
  const link=await m(sam).getByLabel("Shared time clock link").inputValue();assert.match(link,/\/timeclock\/[\w-]{32}$/);
  await m(sam).locator('[data-tcs="photo"]').selectOption("all");await m(sam).locator('[data-tcs="photoRequired"]').check();await m(sam).locator('[data-tcs="dailyOt"]').fill("8");await m(sam).getByLabel("Omar Diaz uses the time clock").uncheck();await m(sam).locator("[data-tcs-box]").evaluate(e=>e.scrollIntoView());await shot(sam,"settings");
  await btn(sam,"Save settings").click();await sam.getByText("Settings saved.").first().waitFor();assert.equal(await m(sam).locator('[data-tcs="dailyOt"]').inputValue(),"8");
  await m(sam).locator("tr",{hasText:"Nora Hale"}).getByRole("button",{name:"Set PIN"}).click();await m(sam).locator("#tcPin").fill("1234");await btn(sam,"Save PIN").click();await sam.getByText("harder to guess",{exact:false}).waitFor();await m(sam).locator("#tcPin").fill("2580");await btn(sam,"Save PIN").click();await sam.getByText("PIN saved.").first().waitFor();await shot(sam,"settings-staff");await sam.evaluate(()=>{close();popStack=[];close()});
  // The shared page: no sign-in, wrong PIN, then a photo and clock in.
  const kiosk=await (await browser.newContext({viewport:{width:1024,height:768},permissions:["camera"]})).newPage();kiosk.on("pageerror",e=>errors.push(e.message));await kiosk.goto(link);await btn(kiosk,"Nora H.").waitFor();assert.equal(await btn(kiosk,"Omar D.").count(),0);await shot(kiosk,"shared-names");
  await btn(kiosk,"Nora H.").click();for(const d of "1111")await btn(kiosk,d).click();await kiosk.getByText("4 tries left",{exact:false}).waitFor();await kiosk.keyboard.type("2580");await btn(kiosk,"Clock in").waitFor();await kiosk.waitForFunction(()=>document.querySelector("video")?.videoWidth>0);await kiosk.waitForTimeout(300);await shot(kiosk,"shared-clock-in");
  await btn(kiosk,"Clock in").click();await kiosk.getByRole("heading",{name:"Clocked in"}).waitFor();await shot(kiosk,"shared-done");await btn(kiosk,"Done").click();await btn(kiosk,"Nora H.").waitFor();assert.equal((await store.query("timePhotos")).length,1);
  const phone=await browser.newPage({viewport:{width:390,height:800}});await phone.goto(link);await btn(phone,"Nora H.").waitFor();assert.equal(await phone.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  // In the EHR, with a photo.
  await nina.reload();await nina.waitForFunction(()=>typeof window.db_ref==="function");await nina.evaluate(()=>nav("timeclock"));await btn(nina,"Clock in").click();await m(nina).locator("video").waitFor();await nina.waitForFunction(()=>document.querySelector("video")?.videoWidth>0);await btn(nina,"Clock in").last().click();await btn(nina,"Clock out").waitFor();assert.equal(await nina.getByText("Employee hours",{exact:true}).count(),0,"no one else's hours");await shot(nina,"my-page");
  // A made-up week, with one long day and one missed clock-out.
  const today=localDay(Date.now(),"America/Chicago"),sun=addDays(today,-new Date(today+"T12:00:00Z").getUTCDay()-7),add=(id,day,a,z)=>sam.evaluate(b=>EdgeAuth.api("/api/timeclock/shift",{method:"POST",body:JSON.stringify({clinic:clinicId,reason:"Entered from paper",...b})}),{staff:id,day,in:a,out:z});
  for(let i=1;i<=5;i++){await add("nina",addDays(sun,i),"08:00","17:00");await add("nora",addDays(sun,i),"08:30",i===3?"19:00":"16:30")}
  await store.commit([{coll:"timeShifts",id:"miss",fields:{clinic,staff:"nora",data:JSON.stringify({id:"miss",clinic,staff:"nora",name:"Nora Hale",in:new Date(Date.parse(addDays(sun,6)+"T15:00:00Z")).toISOString(),out:"",inVia:"Time clock link",outVia:"",edits:[]})}}]);
  await sam.evaluate(start=>EdgeAuth.api("/api/timeclock/settings",{method:"POST",body:JSON.stringify({clinic:clinicId,period:{type:"biweekly",start}})}),sun);
  await sam.evaluate(()=>nav("timeclock"));await sam.getByText("Missed clock-outs count as zero",{exact:false}).waitFor();await shot(sam,"manager",{fullPage:true});
  await sam.locator("tr",{hasText:"Nora Hale"}).getByRole("button",{name:/^Photo/}).first().click();await m(sam).locator("figure img").first().waitFor();await shot(sam,"photo");await sam.evaluate(()=>close());
  await sam.locator("tr",{hasText:"Missed clock-out"}).getByRole("button",{name:"Correct"}).click();await m(sam).locator('[data-tc="out"]').fill("13:00");await btn(sam,"Save correction").click();await sam.getByText("Enter the reason",{exact:false}).waitFor();await m(sam).locator('[data-tc="reason"]').fill("Forgot to clock out");await btn(sam,"Save correction").click();await sam.getByText("Forgot to clock out",{exact:false}).first().waitFor();
  // The report.
  await btn(sam,"Open report").click();await sam.getByText("Hours by employee").first().waitFor();await sam.evaluate(d=>{setReportFrame("custom",d[0],d[1]);render()},[sun,addDays(sun,6)]);await sam.getByText("50",{exact:false}).first().waitFor();await sam.waitForTimeout(800);
  const q=await sam.evaluate(()=>reportModel()),row=n=>q.tables[0].rows.find(r=>r[0].startsWith(n));assert.deepEqual(row("Nina").slice(3,7),["40.00","5.00","0.00","45.00"]);const nr=row("Nora");assert.equal(nr[4],"6.50","2.5 on the long day and 4 past 40 hours");assert.equal(nr[8],0);assert.match(q.summary,/overtime over 8 hours a day/);assert.equal(await sam.evaluate(()=>canExportReport("timeclock")),true);await shot(sam,"report",{fullPage:true});
  // Turned off again: the shared page stops.
  await sam.evaluate(()=>EdgeAuth.api("/api/timeclock/settings",{method:"POST",body:JSON.stringify({clinic:clinicId,enabled:false})}));await kiosk.reload();await kiosk.getByText("isn't active",{exact:false}).waitFor();
  assert.deepEqual(errors,[]);console.log("time clock browser: ok");
 }finally{await browser.close()}process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
