// Turn on the registration link, register as a new patient, book, and see the front desk task (fictional data only).
// Run: node tests/self-registration-browser.cjs (requires Playwright and Chromium).
const {chromium}=require("playwright");
const assert=require("node:assert/strict"),path=require("node:path");
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";process.env.PORT="18894";process.env.OWNER_EMAIL="admin@example.invalid";
const base="http://localhost:18894";
(async()=>{
  const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs");
  await import("../server.mjs");
  const c=(await loadDb({kind:"admin",role:"Administrator",uid:"owner",email:"admin@example.invalid",clinic:"",recordId:""})).clinics[0];
  c.scheduling.providers=[{id:"tp",name:"Dr Test",active:true,days:[1,2,3,4,5]}];c.booking={slug:"main-clinic-test",enabled:true,createdAt:new Date().toISOString()};c.phone="6155550199";
  await store.commit([{coll:"records",id:"clinics__"+c.id,fields:{coll:"clinics",rid:c.id,clinic:c.id,patient:"",data:JSON.stringify(c)}}]);
  const rows=async coll=>(await store.query("records",[["coll",coll]])).map(r=>JSON.parse(r.data));
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
  const errors=[],watch=p=>{p.on("pageerror",e=>errors.push(e.message));p.on("response",async r=>{if(r.status()>=400&&r.url().includes("/api/"))errors.push(r.status()+" "+(await r.text()).slice(0,200))})};
  const shot=async(p,n)=>{if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,n+".png"),fullPage:true})};
  const staff=async()=>{const p=await browser.newPage({viewport:{width:1440,height:1000}});watch(p);await p.addInitScript(()=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:admin@example.invalid",refreshToken:"",exp:Date.now()+3600000})));await p.goto(base+"/app");await p.waitForFunction(()=>typeof window.db_ref==="function");return p};
  try{
    const pt=await browser.newPage({viewport:{width:390,height:844}});watch(pt);
    await pt.goto(base+"/register/main-clinic-test");await pt.getByRole("heading",{name:"Online registration is closed"}).waitFor();
    let page=await staff();
    await page.evaluate(id=>{clinicId=id;nav("settings")},c.id);
    const linksPanel=page.locator('[data-action="fold:links"]');
    if(await linksPanel.getAttribute("aria-expanded")!=="true")await linksPanel.click();
    const row=page.locator(".bl-row",{hasText:"New patient registration"});
    assert.match(await row.innerText(),/\/register\/main-clinic-test/);
    if(process.env.SHOTS)await page.locator(".bl-clinic").first().screenshot({path:path.join(process.env.SHOTS,"reg-links.png")});
    await row.getByRole("button",{name:"Turn on"}).click();await page.evaluate(()=>EdgeSync.flush());
    assert.equal((await rows("clinics")).find(x=>x.id===c.id).booking.register,true);await page.close();
    // The booking page points new patients to registration.
    await pt.goto(base+"/book/main-clinic-test");await pt.getByRole("link",{name:"Register as a new patient first"}).click();
    await pt.getByRole("heading",{name:"New patient registration"}).waitFor();await shot(pt,"reg-form");
    await pt.getByRole("button",{name:"Continue to appointment times"}).click();assert.match(await pt.locator("#rerr").innerText(),/first name/);
    for(const [k,v] of Object.entries({rfn:"Casey",rln:"Newperson",rdob:(new Date().getFullYear()-10)+"-01-01"}))await pt.locator("#"+k).fill(v);
    assert.ok(await pt.locator("#rguard").isVisible(),"guardian fields for a minor");
    await pt.locator("#rdob").fill("1990-02-03");assert.ok(!await pt.locator("#rguard").isVisible());
    await pt.locator("#rsex").selectOption("Female");
    for(const [k,v] of Object.entries({rph:"6155550100",rem:"casey@example.invalid",ra1:"1 Test Street",rci:"Nashville",rzip:"37201"}))await pt.locator("#"+k).fill(v);
    await pt.locator("#rst").selectOption("TN");
    await pt.locator("#rmar").selectOption("Single");await pt.locator("#rpcp").selectOption("Yes");await pt.locator("#rpn").fill("Dr Primary");await pt.locator("#rpay").selectOption("Insurance");assert.ok(await pt.locator("#rins").isVisible());await shot(pt,"reg-form-filled");await pt.locator("#rok").check();
    assert.ok(await pt.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"fits a phone");
    await pt.getByRole("button",{name:"Continue to appointment times"}).click();
    await pt.getByText("Casey Newperson is registered. Now choose a time.").waitFor();
    if(!await pt.locator(".slot").count())await pt.locator("#next").click();
    await pt.locator(".slot").first().click();
    assert.equal(await pt.locator("#nm").count(),0,"details are not asked twice");await shot(pt,"reg-book");
    await pt.locator("#rs").fill("New patient visit");await pt.getByRole("button",{name:"Book appointment"}).click();
    await pt.getByRole("heading",{name:/You.re booked/}).waitFor();await shot(pt,"reg-done");
    const p=(await rows("patients")).filter(x=>x.name==="Casey Newperson");assert.equal(p.length,1);
    const a=(await rows("appointments")).find(x=>x.reason==="New patient visit");assert.equal(a.patient,p[0].id);
    assert.equal(await pt.evaluate(()=>JSON.stringify([{...localStorage},{...sessionStorage}]).includes("Newperson")),false,"nothing is kept in the browser");
    // Straight on to consent and the health history.
    await pt.getByRole("link",{name:"Complete your forms now"}).click();await pt.waitForURL(/\/sign\//);
    await pt.locator("input[type=date]").first().fill("1990-02-03");await pt.locator("button").first().click();
    await pt.waitForFunction(()=>/consent|health history|questionnaire/i.test(document.querySelector("main").innerText)&&!/confirm your date of birth/i.test(document.querySelector("h1,h2").innerText));await shot(pt,"reg-sign");
    page=await staff();await page.evaluate(id=>{clinicId=id;inboxTab="tasks";nav("inbox")},c.id);
    await page.getByText("New patient registered online").first().waitFor();await shot(page,"reg-inbox");
    await page.evaluate(()=>taskDetail(scoped("tasks").find(t=>t.id.startsWith("reg-")).id));
    assert.match(await page.locator("#modal-root").innerText(),/1 Test Street, Nashville, TN 37201[\s\S]*Appointment: .* on \d{4}-/);
    await page.evaluate(id=>{close();chart(id);render()},p[0].id);
    assert.deepEqual(errors,[]);
    console.log("Self-registration browser test passed");
  }finally{await browser.close()}
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
