// Security monitor in the real local server and browser; fictional people. Run: node tests/security-monitor-browser.cjs
const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"sec-owner@example.invalid",PORT:"18981"});for(const k of ["SMTP_HOST","SMTP_USER","SMTP_PASS"])delete process.env[k];
const base="http://127.0.0.1:18981",US="18.9.22.69",DE="141.30.0.1";
(async()=>{
 const {store}=await import("../lib/store.mjs"),{mockMail}=await import("../lib/mailer.mjs"),{loadDb}=await import("../lib/api.mjs"),clinic=(await loadDb({kind:"admin",uid:"o"})).clinics[0].id;
 const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic:x.clinic||x.id,patient:coll==="patients"?x.id:"",data:JSON.stringify(x)}}),c=JSON.parse((await store.get("records","clinics__"+clinic)).data);
 const staff=(id,name,role,cl=clinic)=>[rec("staff",{id,clinic:cl,name,role,email:id+"@example.invalid",access:{status:"Active",grants:[],history:[]}}),{coll:"invites",id:encodeURIComponent(id+"@example.invalid"),fields:{kind:"staff",role,clinic:cl,recordId:id}}];
 await store.commit([rec("clinics",{...c,id:"far",name:"Second Clinic"}),...staff("sub1","Fictional Sub","Subadministrator"),...staff("nurse1","Fictional Nurse","Nurse"),...staff("desk2","Second Desk","Front desk","far"),rec("patients",{id:"sp1",clinic,name:"Zed Private",dob:"1980-01-01",ins:"Self pay",dx:[],medications:[]})]);
 await import("../server.mjs");for(let i=0;i<40;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]}),errors=[];
 const as=async(email,ip)=>{const ctx=await browser.newContext({viewport:{width:1280,height:1000}});await ctx.route(base+"/**",r=>r.continue({headers:{...r.request().headers(),"x-forwarded-for":ip}}));const p=await ctx.newPage();p.on("pageerror",e=>errors.push(e.message));await p.addInitScript(e=>window===window.top&&sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e,refreshToken:"",exp:Date.now()+3600000})),email);p.enter=async()=>{await p.goto(base+"/app");await p.waitForFunction(()=>typeof window.db_ref==="function")};await p.enter();return p};
 const shot=async(p,n,full=true)=>{if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+"/"+n+".png",fullPage:full})};
 try{
  const nurse=await as("nurse1@example.invalid",US);await nurse.evaluate(()=>chart("sp1"));await nurse.waitForTimeout(300);
  assert.equal((await store.query("securityEvents",[["kind","chart"]])).length,1,"opening a chart is logged");assert.equal(await nurse.evaluate(()=>effectivePages().includes("security")),false);assert.equal(await nurse.evaluate(()=>EdgeAuth.api("/api/security/status?clinic="+clinicId).then(()=>200,e=>e.status)),403);
  await as("nurse1@example.invalid",DE);await as("desk2@example.invalid",DE);
  for(let i=0;i<5;i++)await fetch(base+"/api/signin-failed",{method:"POST",headers:{"content-type":"application/json","x-forwarded-for":"18.7.7.7"},body:JSON.stringify({email:"nurse1@example.invalid"})});
  const admin=await as("sec-owner@example.invalid",US);await admin.evaluate(()=>nav("security"));await admin.getByText("To review",{exact:true}).waitFor();const text=await admin.locator("main").innerText();
  for(const x of ["Sign-in from outside the US","Back-to-back failed sign-ins from one address","Germany","Fictional Nurse","Second Desk","Charts opened"])assert.ok(text.includes(x),x);await shot(admin,"sec-page");
  // Whole system or one clinic.
  await admin.locator("[data-sec-scope]").selectOption(clinic);await admin.getByText("leaving the EHR at",{exact:false}).waitFor();await admin.getByText("To review",{exact:true}).waitFor();assert.equal((await admin.locator("main").innerText()).includes("Second Desk"),false);
  // A subadministrator has no view until approved by name.
  const sub=await as("sub1@example.invalid",US);assert.equal(await sub.evaluate(()=>effectivePages().includes("security")),false);
  await admin.locator("[data-sec-settings]").click();await admin.getByLabel("Fictional Sub").check();await shot(admin,"sec-clinic-settings");await admin.getByRole("button",{name:"Save settings"}).click();await admin.getByText("Settings saved.").waitFor();
  await sub.enter();await sub.evaluate(()=>nav("security"));await sub.getByText("To review",{exact:true}).waitFor();const st=await sub.locator("main").innerText();assert.ok(st.includes("Fictional Nurse"));assert.equal(st.includes("Second Desk"),false);assert.equal(await sub.locator("[data-sec-settings],[data-sec-scope],[data-sec-review]").count(),0,"view only");await shot(sub,"sec-sub");
  // Add a report recipient and send a sample.
  await admin.evaluate(()=>close());await admin.locator("[data-sec-scope]").selectOption("all");await admin.locator("[data-sec-settings]").click();await admin.getByRole("button",{name:"Add person"}).click();const row=admin.locator("[data-sec-person]").last();await row.locator('[name="email"]').fill("not-an-email");await admin.getByRole("button",{name:"Save settings"}).click();await admin.getByText("valid email address",{exact:false}).waitFor();
  await row.locator('[name="email"]').fill("manager@example.invalid");await row.locator('[name="name"]').fill("Fictional Manager");await row.locator('[name="scope"]').selectOption(clinic);await shot(admin,"sec-settings");await admin.getByRole("button",{name:"Save settings"}).click();await admin.getByText("Settings saved.").waitFor();assert.equal(await admin.locator('[data-sec-person] [name="email"]').inputValue(),"manager@example.invalid");
  mockMail.length=0;await admin.getByRole("button",{name:"Send me a sample"}).click();await admin.getByText("A sample was sent",{exact:false}).waitFor();assert.equal(mockMail[0].to,"sec-owner@example.invalid");
  await admin.evaluate(()=>close());await admin.locator("[data-sec-review]").first().click();await admin.locator('[name="note"]').fill("Checked with them");await admin.locator("#modal-root").getByRole("button",{name:"Mark reviewed"}).click();await admin.getByText("Checked with them",{exact:false}).waitFor();
  const day=(await store.query("securityEvents",[]))[0].day,{reviewDay}=await import("../lib/security-monitor.mjs");await reviewDay(day);
  assert.equal(mockMail.some(m=>/Zed|Private/.test(m.text+m.html)),false);assert.deepEqual(errors,[]);console.log("Security monitor browser test passed");
 }finally{await browser.close()}
 process.exit(process.exitCode||0);
})().catch(e=>{console.error(e);process.exit(1)});
