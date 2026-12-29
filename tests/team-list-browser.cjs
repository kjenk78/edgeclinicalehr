// The Team tile: one short row per person, access behind the name, other actions behind More.
const {chromium}=require("playwright"),assert=require("node:assert/strict");
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"team-owner@example.invalid",PORT:"18994"});
const base="http://127.0.0.1:18994",shots=process.env.SHOTS;
(async()=>{
 const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs");
 const clinic=(await loadDb({kind:"admin",uid:"o"})).clinics[0].id;
 const person=(id,name,role,access)=>{const x={id,clinic,name,role,email:id+"@example.invalid",access:{status:"Active",history:[],grants:[],...access}};return [{coll:"records",id:"staff__"+id,fields:{coll:"staff",rid:id,clinic,patient:"",data:JSON.stringify(x)}},{coll:"invites",id:encodeURIComponent(x.email),fields:{kind:"staff",role,clinic,recordId:id}}]};
 await store.commit([...person("alex","Alex Morgan, MD","Supervising physician"),...person("jamie","Jamie Cole, RN","Nurse",{grants:["schedule","registration","rooming","payments","inbox","kiosk","clearflags","mergecharts"],viewGrants:["encounters","clinicalchart","reminders"]}),...person("riley","Riley Brooks, NP","Clinician",{grants:["schedule","registration","rooming","payments","billing","inventory","inventoryAdjust","inventoryCostView","inbox","telehealth","forms","templates"]}),...person("pat","Pat Reyes","Subadministrator"),...person("casey","Casey Lane, FNP","Clinician"),...person("drew","Drew Hall, PMHNP","Clinician")]);
 await import("../server.mjs");for(let i=0;i<40;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]}),errors=[];
 const login=async email=>{const page=await(await browser.newContext({viewport:{width:1500,height:950}})).newPage();page.setDefaultTimeout(12000);page.on("pageerror",e=>errors.push(e.message));await page.addInitScript(e=>window===window.top&&sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e,refreshToken:"",exp:Date.now()+3600000})),email);await page.goto(base+"/app");await page.waitForFunction(()=>window.EDGE_REAL?.me&&typeof nav==="function");await page.evaluate(()=>nav("settings"));return page};
 try{
  const p=await login("team-owner@example.invalid"),tile=p.locator("section.panel.fold",{has:p.getByRole("heading",{name:"Team",exact:true})});
  const fold=tile.locator(".fold-toggle");
  if(await fold.getAttribute("aria-expanded")!=="true")await fold.click();
  const row=n=>tile.locator(".team-item",{hasText:n}),jamie=row("Jamie Cole");
  await jamie.waitFor();
  assert.match(await jamie.innerText(),/8 extras, 3 view only/);assert.match(await row("Alex Morgan").innerText(),/Standard for role/);
  assert.equal(await jamie.getByRole("button",{name:"Delete"}).isVisible(),false);assert.equal(await jamie.getByText("Encounter notes").isVisible(),false);
  if(shots)await tile.screenshot({path:shots+"/team1.png"});
  await jamie.locator(".team-name").click();assert.ok(await jamie.getByText("View only",{exact:true}).isVisible());assert.ok(await jamie.getByText(/Encounter notes/).isVisible());
  const riley=row("Riley Brooks");await riley.getByRole("button",{name:/^More/}).click();
  for(const n of ["Credentials","Signing PIN","Change role","Deactivate","Delete"])assert.ok(await riley.getByRole("button",{name:n,exact:true}).isVisible(),n);
  assert.equal(await jamie.getByRole("button",{name:"Signing PIN"}).count(),0);
  if(shots)await tile.screenshot({path:shots+"/team2.png"});
  // Credentials open from the person's row: several licenses, a DEA, supervision and history in one profile.
  const modal0=p.locator("#modal-root");
  assert.ok(await jamie.getByText("Nothing entered yet").isVisible());
  await riley.getByRole("button",{name:"Credentials",exact:true}).click();await modal0.getByText("Provider credentials · Riley Brooks, NP").waitFor();
  await modal0.getByRole("button",{name:"Edit identification"}).click();await modal0.locator('[name="npi"]').fill("1234567893");await modal0.locator('button[type="submit"]').click();
  for(const [st,exp,num] of [["TN","2099-01-31","TEST-1"],["MI","2020-01-31","TEST-2"]]){await modal0.getByRole("button",{name:"Add license"}).click();await modal0.locator('[name="type"]').fill("APRN");await modal0.locator('[name="number"]').fill(num);await modal0.locator('[name="state"]').selectOption(st);await modal0.locator('[name="expiration"]').fill(exp);await modal0.locator('button[type="submit"]').click();await modal0.getByRole("button",{name:"Add license"}).waitFor()}
  await modal0.getByRole("button",{name:"Add DEA registration"}).click();await modal0.locator('[name="number"]').fill("AB1234560");await modal0.locator('[name="state"]').selectOption("TN");await modal0.locator('[name="expiration"]').fill("2099-01-31");await modal0.locator('button[type="submit"]').click();await p.getByText("That DEA number isn't valid").first().waitFor();
  await modal0.locator('[name="number"]').fill("AB1234563");await modal0.locator('button[type="submit"]').click();await modal0.getByRole("button",{name:"Add DEA registration"}).waitFor();
  assert.match(await modal0.innerText(),/••••EST-1|••••ST-1/);assert.doesNotMatch(await modal0.innerText(),/AB1234563/);
  if(shots)await modal0.locator(".modal").screenshot({path:shots+"/cred1.png"});
  await modal0.getByRole("button",{name:"Add license"}).click();await modal0.locator('[name="type"]').fill("RN");await modal0.locator('[name="number"]').fill("TEST-9");await modal0.locator('[name="state"]').selectOption("KY");await modal0.locator('[name="expiration"]').fill("2099-01-31");await modal0.locator('button[type="submit"]').click();
  await modal0.locator("tr",{hasText:"KY"}).getByRole("button",{name:"Delete"}).click();await modal0.getByText("Delete permanently").waitFor();if(shots)await modal0.locator(".modal").screenshot({path:shots+"/del.png"});await modal0.locator('[name="reason"]').fill("Entered by mistake");await modal0.getByRole("button",{name:"Delete permanently"}).click();
  await modal0.getByText("Deleted RN license · KY").waitFor();assert.equal(await modal0.locator("tr",{hasText:"KY"}).count(),0);
  await p.evaluate(()=>close());await riley.getByText("Credential expired").waitFor();await riley.locator(".team-name").click();assert.ok(await riley.getByText("NPI on file",{exact:false}).isVisible());if(shots)await tile.screenshot({path:shots+"/cred2.png"});
  await p.evaluate(()=>nav("credentialing"));const pr=p.locator(".team-item",{hasText:"Riley Brooks"});await pr.getByText("Expired",{exact:true}).first().waitFor();assert.equal(await pr.getByText(/ST-2/).isVisible(),false);await pr.locator(".team-name").click();assert.ok(await pr.getByText(/ST-2/).isVisible());assert.doesNotMatch(await pr.innerText(),/AB1234563|1234567893/);await p.waitForTimeout(3500);if(shots)await p.screenshot({path:shots+"/cred3.png"});
  await pr.getByRole("button",{name:"Open profile"}).click();await modal0.getByText("Provider credentials · Riley Brooks, NP").waitFor();await p.evaluate(()=>close());await p.evaluate(()=>nav("settings"));await jamie.waitFor();
  // Redrawing the page keeps what was open; the whole tile still folds away and comes back.
  await p.evaluate(()=>render());assert.ok(await jamie.getByText(/Encounter notes/).isVisible());
  await fold.click();assert.equal(await tile.locator(".team-item").count(),0);await fold.click();await jamie.waitFor();
  const modal=p.locator("#modal-root");
  await jamie.getByRole("button",{name:"Edit access"}).click();await modal.getByText("Jamie Cole",{exact:false}).first().waitFor();assert.ok(await modal.locator('[name="grant_schedule"]').isVisible());await p.evaluate(()=>close());
  await riley.getByRole("button",{name:"Change role",exact:true}).click();await modal.getByRole("dialog").waitFor();await p.evaluate(()=>close());
  for(const [n,t] of [["Provider","Add provider"],["Staff member",/Add staff|Add/]]){await tile.getByRole("button",{name:"Add person"}).click();await modal.getByText("Who are you adding?").waitFor();if(shots&&n==="Provider")await p.screenshot({path:shots+"/team3.png"});await modal.getByRole("button",{name:n,exact:true}).click();await modal.locator('[name="name"]').waitFor();assert.match(await modal.getByRole("dialog").getAttribute("aria-label"),new RegExp(t));await p.evaluate(()=>close())}
  // The Administrator console opens the same rows from each clinic, and comes back to them after a change.
  await p.evaluate(()=>nav("accessconsole"));const group=modal.locator("[data-clinic-staff]"),cr=n=>group.locator(".team-item",{hasText:n}),openStaff=()=>p.getByRole("button",{name:"6 staff"}).click();
  assert.equal(await p.getByText("Staff access & additional permissions").count(),0);await p.waitForTimeout(3000);if(shots)await p.screenshot({path:shots+"/console0.png"});await openStaff();
  await cr("Riley Brooks").getByRole("button",{name:/^More/}).click();for(const n of ["Credentials","Signing PIN","Report access","Reset password","Add clinic site","Add e-prescribing"])assert.ok(await cr("Riley Brooks").getByRole("button",{name:n,exact:true}).isVisible(),n);
  await cr("Jamie Cole").locator(".team-name").click();assert.ok(await cr("Jamie Cole").getByText(/Password reset: None/).isVisible());if(shots)await p.screenshot({path:shots+"/console.png"});
  await cr("Jamie Cole").getByRole("button",{name:"Manage",exact:true}).click();await modal.getByText(/Manage staff/).waitFor();await modal.locator('[name="grant_reminders"]').selectOption({index:0});await modal.locator('[name="reason"]').fill("Test change");await modal.locator('[name="confirmed"]').check();await modal.locator('button[type="submit"]').click();
  await cr("Jamie Cole").getByText("8 extras, 2 view only").waitFor();
  await cr("Riley Brooks").getByRole("button",{name:"Credentials",exact:true}).click();await modal.getByText("Provider credentials · Riley Brooks, NP").waitFor();await modal.getByRole("button",{name:"Close"}).last().click();await group.waitFor();
  await group.getByRole("button",{name:"Add person"}).click();await modal.getByRole("button",{name:"Provider",exact:true}).click();await modal.locator('[name="name"]').waitFor();await modal.getByRole("button",{name:"Close"}).last().click();await group.waitFor();
  await cr("Riley Brooks").getByRole("button",{name:"Add e-prescribing"}).click();await cr("Riley Brooks").getByText("E-prescribing add-on",{exact:true}).waitFor();
  await p.evaluate(()=>{close();nav("accessconsole")});await openStaff();await group.waitFor();await modal.getByRole("button",{name:"Close"}).last().click();await p.waitForTimeout(300);assert.equal(await modal.locator(".modal").count(),0,"closing the staff popup leaves it closed");
  await p.evaluate(()=>nav("settings"));await jamie.waitFor();
  await p.setViewportSize({width:390,height:844});assert.ok(await tile.evaluate(e=>e.scrollWidth<=e.clientWidth+1),"fits a phone");if(shots)await tile.screenshot({path:shots+"/team4.png"});
  // A subadministrator without the console can edit others, never delete them, and cannot act on their own row.
  const s=await login("pat@example.invalid"),st=s.locator("section.panel.fold",{has:s.getByRole("heading",{name:"Team",exact:true})}),sf=st.locator(".fold-toggle");
  if(await sf.getAttribute("aria-expanded")!=="true")await sf.click();
  const sj=st.locator(".team-item",{hasText:"Jamie Cole"});await sj.getByRole("button",{name:/^More/}).click();
  assert.ok(await sj.getByRole("button",{name:"Change role"}).isVisible());assert.equal(await sj.getByRole("button",{name:"Delete"}).count(),0);assert.equal(await st.getByRole("button",{name:"Add person"}).count(),0);
  assert.equal(await st.locator(".team-item",{hasText:"Pat Reyes"}).getByRole("button",{name:"Edit access"}).count(),0);
  // Without Credential access: no credential buttons, and no numbers in the browser at all.
  assert.equal(await st.getByRole("button",{name:/redentials/}).count(),0);assert.equal(await s.evaluate(()=>/AB1234563|TEST-1/.test(JSON.stringify(db))),false);
  assert.deepEqual(errors,[]);console.log("PASS: team rows, access detail, More, tile fold, Add person, phone width and subadministrator limits.");
 }finally{await browser.close()}process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
