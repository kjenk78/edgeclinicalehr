// Login locations in the real local server and browser; fictional people and documentation-only addresses.
// Run: node tests/clinic-network-browser.cjs (requires Playwright and Chromium).
const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"net-owner@example.invalid",PORT:"18977"});
const base="http://127.0.0.1:18977",OFFICE="203.0.113.25",HOME="198.51.100.7";
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),clinic=(await loadDb({kind:"admin",uid:"o"})).clinics[0].id;
 const staff=(id,name,role)=>[{coll:"records",id:"staff__"+id,fields:{coll:"staff",rid:id,clinic,patient:"",data:JSON.stringify({id,clinic,name,role,email:id+"@example.invalid",access:{status:"Active",grants:[],history:[]}})}},{coll:"invites",id:encodeURIComponent(id+"@example.invalid"),fields:{kind:"staff",role,clinic,recordId:id}}];
 await store.commit([...staff("sub1","Fictional Sub","Subadministrator"),...staff("nurse1","Fictional Nurse","Nurse")]);
 await import("../server.mjs");for(let i=0;i<40;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]}),errors=[];
 const as=async(email,ip)=>{const ctx=await browser.newContext({viewport:{width:1100,height:900}});await ctx.route(base+"/**",r=>r.continue({headers:{...r.request().headers(),"x-forwarded-for":OFFICE+", "+ip}}));const p=await ctx.newPage();p.on("pageerror",e=>errors.push(e.message));await p.addInitScript(e=>window===window.top&&sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e,refreshToken:"",exp:Date.now()+3600000})),email);await p.goto(base+"/app");p.ready=()=>p.waitForFunction(()=>typeof window.db_ref==="function");return p};
 const shot=async(p,n)=>{if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+"/"+n+".png"})};
 const openForm=async p=>{await p.evaluate(id=>siteManageForm(id),clinic);const row=p.locator(".site-row",{hasText:"Login locations"});await row.getByRole("button",{name:"Settings"}).click();await p.locator("[data-net-form]").waitFor()};
 try{
  const nurse=await as("nurse1@example.invalid",HOME);await nurse.ready();assert.equal(await nurse.evaluate(id=>EdgeClinicNetwork.button(id),clinic),"","nurses have no access to the setting");
  // Subadministrator, at the office: can reach it from settings, can't lock themselves out, then turns it on.
  const sub=await as("sub1@example.invalid",OFFICE);await sub.ready();await sub.evaluate(()=>nav("settings"));await shot(sub,"net-sub");await sub.getByRole("button",{name:"Login locations"}).click();await sub.locator("[data-net-form]").waitFor();
  await sub.locator('[name="enabled"]').check();await sub.locator('[name="address"]').fill(HOME);await sub.getByRole("button",{name:"Save locations"}).click();await sub.getByText("This would lock you out",{exact:false}).waitFor();
  await sub.locator('[name="address"]').fill("192.168.1.10");await sub.getByRole("button",{name:"Save locations"}).click();await sub.getByText("used only inside a building",{exact:false}).waitFor();
  await sub.locator("[data-net-remove]").click();await sub.getByRole("button",{name:"Add the network I\u2019m on",exact:false}).click();assert.equal(await sub.locator('[name="address"]').inputValue(),OFFICE);await sub.locator('[name="label"]').fill("Front office");await shot(sub,"net-form");
  await sub.getByRole("button",{name:"Save locations"}).click();await sub.getByText("Saved. Staff access is limited",{exact:false}).waitFor();await shot(sub,"net-saved");
  // The nurse's open session elsewhere stops working, and a new sign-in explains why.
  assert.equal(await nurse.evaluate(()=>EdgeAuth.api("/api/session").then(()=>200,e=>e.status)),403);await nurse.reload();await nurse.getByText("only from approved locations",{exact:false}).waitFor();assert.match(await nurse.locator("body").innerText(),new RegExp(HOME.replace(/\./g,"\\.")));await shot(nurse,"net-blocked");
  const inside=await as("nurse1@example.invalid",OFFICE);await inside.ready();
  // The organization administrator is never blocked and can recover the clinic from anywhere.
  const admin=await as("net-owner@example.invalid",HOME);await admin.ready();await openForm(admin);assert.equal(await admin.locator('[name="label"]').inputValue(),"Front office");await admin.locator('[name="enabled"]').uncheck();await admin.getByRole("button",{name:"Save locations"}).click();await admin.getByText("open from any location.",{exact:false}).last().waitFor();
  await nurse.reload();await nurse.ready();
  // One person can be limited while the clinic stays open to everyone else.
  await sub.reload();await sub.ready();await sub.evaluate(()=>nav("settings"));await sub.getByRole("button",{name:"Login locations"}).click();await sub.locator("[data-net-form]").waitFor();
  assert.deepEqual((await sub.locator("[data-net-pick] option").allInnerTexts()).slice(1),["Fictional Nurse \u00b7 Nurse"]);await sub.getByRole("button",{name:"Set limits"}).click();await sub.getByText("Choose a staff member first.").waitFor();await shot(sub,"net-people");
  await sub.locator("[data-net-pick]").selectOption("nurse1");await sub.getByRole("button",{name:"Set limits"}).click();await sub.getByText("Allow Fictional Nurse to use",{exact:false}).waitFor();
  await sub.locator('[name="enabled"]').check();await sub.locator('[name="address"]').fill(OFFICE);await sub.getByRole("button",{name:"Save locations"}).click();await sub.getByText("Saved. This person can sign in only",{exact:false}).waitFor();await shot(sub,"net-person");
  await nurse.reload();await nurse.getByText("only from approved locations",{exact:false}).waitFor();await inside.reload();await inside.ready();
  await sub.getByRole("button",{name:"Back to clinic locations"}).click();await sub.locator(".site-row",{hasText:"Fictional Nurse"}).getByText("1 location",{exact:false}).waitFor();
  assert.deepEqual(errors,[]);console.log("Login location browser test passed");
 }finally{await browser.close()}
 process.exit(process.exitCode||0);
})().catch(e=>{console.error(e);process.exit(1)});
