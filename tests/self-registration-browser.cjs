// Turn on the registration link, register as a new patient, book, and see the front desk task (fictional data only).
// Run: node tests/self-registration-browser.cjs (requires Playwright and Chromium).
const {chromium}=require("playwright");
const assert=require("node:assert/strict"),path=require("node:path");
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";process.env.EDGE_SMS="mock";process.env.PORT="18894";process.env.OWNER_EMAIL="admin@example.invalid";
const base="http://localhost:18894";
(async()=>{
  const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),{smsOutbox}=await import("../lib/sms.mjs");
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
    const yes=/existing patient/,no=/No, I.m a new patient/,ask=pt.getByRole("heading",{name:/Have you been seen at .* before\?/});
    // An older registration link asks the same question. Without choices saved, new patients can book directly, as before.
    await pt.goto(base+"/register/main-clinic-test");await ask.waitFor();await shot(pt,"start");await pt.getByRole("button",{name:no}).click();await pt.getByRole("heading",{name:"Book an appointment"}).waitFor();
    let page=await staff();
    await page.evaluate(id=>{clinicId=id;nav("settings")},c.id);
    const linksPanel=page.locator('[data-action="fold:links"]');
    if(await linksPanel.getAttribute("aria-expanded")!=="true")await linksPanel.click();
    const row=page.locator(".bl-row",{hasText:"Booking and registration"}),options=async(d,then)=>{await row.getByRole("button",{name:"Patient options"}).click();const m=page.locator(".modal");for(const [k,v] of Object.entries(d)){const f=m.locator('[name="'+k+'"]');if(/Message/.test(k))await f.fill(v);else await f.selectOption(v)}if(then)await m.screenshot({path:path.join(then,"options.png")});await m.getByRole("button",{name:"Save options"}).click();await page.evaluate(()=>EdgeSync.flush())};
    assert.equal(await page.locator(".bl-row",{hasText:"New patient registration"}).count(),0);
    assert.match(await row.innerText(),/\/book\/main-clinic-test/);
    if(process.env.SHOTS)await page.locator(".bl-clinic").first().screenshot({path:path.join(process.env.SHOTS,"reg-links.png")});
    // Not taking new patients online: they see the clinic's own message, and existing patients go to the portal.
    await options({newPatients:"off",newMessage:"Our new-patient list is full until March. <b>Ask</b> about the waitlist.",existingPatients:"portal"},process.env.SHOTS);
    await pt.goto(base+"/book/main-clinic-test");await ask.waitFor();await pt.getByRole("button",{name:no}).click();await pt.getByRole("heading",{name:"New patients: please call us"}).waitFor();
    assert.match(await pt.locator("main").innerText(),/list is full until March\. <b>Ask<\/b> about the waitlist\.[\s\S]*Call .* at 6155550199/);await shot(pt,"start-off");
    await pt.goBack();await ask.waitFor();await pt.getByRole("button",{name:yes}).click();await pt.waitForURL(base+"/portal/main-clinic-test");
    // Register only: details are taken, and no times are offered.
    await options({newPatients:"registerOnly",existingPatients:"book"});await pt.goto(base+"/book/main-clinic-test");await pt.getByRole("button",{name:no}).click();await pt.getByRole("button",{name:"Send registration"}).waitFor();
    const fillRegister=async(first,phone)=>{
      for(const [k,v] of Object.entries({rfn:first,rln:"NoTexts",rdob:"1990-02-03",rph:phone,rem:first+"@example.invalid",ra1:"1 Test Street",rci:"Nashville",rzip:"37201"}))await pt.locator("#"+k).fill(v);
      await pt.locator("#rsex").selectOption("Female");await pt.locator("#rst").selectOption("TN");await pt.locator("#rok").check();
    };
    // The default is selected, but cannot turn on SMS without a separate affirmative click.
    assert.equal(await pt.locator("#rsms").isChecked(),true);
    await fillRegister("Uncheck","6155550141");await pt.locator("#rsms").uncheck();await pt.getByRole("button",{name:"Send registration"}).click();
    await pt.getByText("Thank you, Uncheck NoTexts.").waitFor();assert.equal((await rows("patients")).find(x=>x.name==="Uncheck NoTexts").smsConsent,"No");
    await pt.reload();await pt.getByRole("button",{name:"Send registration"}).waitFor();
    await fillRegister("Decline","6155550142");await pt.getByRole("button",{name:"Send registration"}).click();
    await pt.getByRole("dialog",{name:"Confirm text reminders"}).waitFor();
    assert.match(await pt.locator("#rsmsDetails").innerText(),/6155550142.*Reply STOP/);
    assert.equal((await rows("patients")).filter(x=>x.name==="Decline NoTexts").length,0);
    await pt.getByRole("button",{name:"Back to registration"}).click();assert.equal(await pt.locator("#rsmsDialog").isVisible(),false);
    await pt.getByRole("button",{name:"Send registration"}).click();
    await pt.getByRole("button",{name:"Continue without texts"}).click();
    await pt.getByText("Thank you, Decline NoTexts.").waitFor();assert.equal((await rows("patients")).find(x=>x.name==="Decline NoTexts").smsConsent,"No");
    assert.equal(smsOutbox.length,0,"no text sent before affirmation or for opted-out registrations");
    await options({newPatients:"register"});assert.match(await row.innerText(),/New: Register online, then book a visit\. Existing: Book a visit online/);if(process.env.SHOTS)await page.locator(".bl-clinic").first().screenshot({path:path.join(process.env.SHOTS,"links-after.png")});
    // A new link keeps the clinic's choices.
    await page.evaluate(id=>{saveBookingRegen({id});C().booking.slug="main-clinic-test";persistDb()},c.id);await page.waitForTimeout(300);await page.evaluate(()=>EdgeSync.flush());assert.equal((await rows("clinics")).find(x=>x.id===c.id).booking.newPatients,"register");
    assert.equal((await rows("clinics")).find(x=>x.id===c.id).booking.register,true);await page.close();
    // Someone who isn't on file can't book as an existing patient, and is offered registration.
    await pt.goto(base+"/book/main-clinic-test");await pt.getByRole("button",{name:yes}).click();await pt.getByRole("heading",{name:"Book an appointment"}).waitFor();if(!await pt.locator(".slot").count())await pt.locator("#next").click();await pt.locator(".slot").first().click();
    await pt.locator("#nm").fill("Nobody Onfile");await pt.locator("#dob").fill("1991-01-01");await pt.locator("#ph").fill("6155550133");await pt.getByRole("button",{name:"Book appointment"}).click();await pt.locator("#err",{hasText:"with those details"}).waitFor();await shot(pt,"start-nomatch");assert.equal((await rows("patients")).filter(x=>x.name==="Nobody Onfile").length,0);assert.match(errors.pop(),/^422/);
    await pt.locator("[data-newhelp] button").click();
    await pt.getByRole("heading",{name:"New patient registration"}).waitFor();await shot(pt,"reg-form");
    assert.ok(!/\(optional\)/i.test(await pt.locator("#rf").innerText()),"no optional labels on registration form");await pt.getByRole("heading",{name:"Emergency contact"}).waitFor();
    await pt.getByRole("button",{name:"Continue to appointment times"}).click();assert.match(await pt.locator("#rerr").innerText(),/first name/);
    for(const [k,v] of Object.entries({rfn:"Casey",rln:"Newperson",rdob:(new Date().getFullYear()-10)+"-01-01"}))await pt.locator("#"+k).fill(v);
    assert.ok(await pt.locator("#rguard").isVisible(),"guardian fields for a minor");
    await pt.locator("#rdob").fill("1990-02-03");assert.ok(!await pt.locator("#rguard").isVisible());
    await pt.locator("#rsex").selectOption("Female");
    for(const [k,v] of Object.entries({rph:"6155550100",rem:"casey@example.invalid",ra1:"1 Test Street",rci:"Nashville",rzip:"37201"}))await pt.locator("#"+k).fill(v);
    await pt.locator("#rst").selectOption("TN");
    await pt.locator("#rmar").selectOption("Single");await pt.locator("#rpcp").selectOption("Yes");await pt.locator("#rpn").fill("Dr Primary");await pt.locator("#rpay").selectOption("Insurance");assert.ok(await pt.locator("#rins").isVisible());await shot(pt,"reg-form-filled");await pt.locator("#rok").check();
    await pt.locator("#recn").fill("Morgan Example");await pt.getByRole("button",{name:"Continue to appointment times"}).click();assert.match(await pt.locator("#rerr").innerText(),/relationship to the patient/);
    await pt.locator("#recr").fill("Friend");await pt.locator("#recp").fill("6155550134");await shot(pt,"reg-emergency");
    assert.ok(await pt.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"fits a phone");
    assert.equal(await pt.locator("#rsms").isChecked(),true);
    await pt.getByRole("button",{name:"Continue to appointment times"}).click();
    await pt.getByRole("dialog",{name:"Confirm text reminders"}).waitFor();assert.equal((await rows("patients")).filter(x=>x.name==="Casey Newperson").length,0);
    assert.equal(smsOutbox.length,0);await shot(pt,"confirm-reminders");
    await pt.getByRole("button",{name:"Agree to texts and continue"}).click();
    await pt.getByText("Casey Newperson is registered. Now choose a time.").waitFor();
    if(!await pt.locator(".slot").count())await pt.locator("#next").click();
    await pt.locator(".slot").first().click();
    assert.equal(await pt.locator("#nm").count(),0,"details are not asked twice");await shot(pt,"reg-book");
    await pt.locator("#rs").fill("New patient visit");await pt.getByRole("button",{name:"Book appointment"}).click();
    await pt.getByRole("heading",{name:/You.re booked/}).waitFor();await shot(pt,"reg-done");
    const p=(await rows("patients")).filter(x=>x.name==="Casey Newperson");assert.equal(p.length,1);assert.deepEqual(p[0].registration.emergency,{name:"Morgan Example",relationship:"Friend",phone:"6155550134"});assert.equal(p[0].smsConsent,"Yes");assert.ok(p[0].smsConsentAt);assert.match(p[0].smsConsentSource,/affirmative confirmation/);assert.match(p[0].smsConsentDisclosure,/6155550100.*Reply STOP/);
    const a=(await rows("appointments")).find(x=>x.reason==="New patient visit");assert.equal(a.patient,p[0].id);
    assert.equal(await pt.evaluate(()=>JSON.stringify([{...localStorage},{...sessionStorage}]).includes("Newperson")),false,"nothing is kept in the browser");
    // Straight on to consent and the health history.
    await pt.getByRole("link",{name:"Complete your forms now"}).click();await pt.waitForURL(/\/sign\//);
    await pt.locator("input[type=date]").first().fill("1990-02-03");await pt.locator("button").first().click();
    await pt.waitForFunction(()=>/consent|health history|questionnaire/i.test(document.querySelector("main").innerText)&&!/confirm your date of birth/i.test(document.querySelector("h1,h2").innerText));await shot(pt,"reg-sign");
    page=await staff();await page.evaluate(id=>{clinicId=id;inboxTab="tasks";nav("inbox")},c.id);
    await page.getByText("New patient registered online").first().waitFor();await shot(page,"reg-inbox");
    await page.evaluate(id=>taskDetail(scoped("tasks").find(t=>t.id.startsWith("reg-")&&t.patient===id).id),p[0].id);
    assert.match(await page.locator("#modal-root").innerText(),/1 Test Street, Nashville, TN 37201[\s\S]*Appointment: .* on \d{4}-/);
    assert.match(await page.locator("#modal-root").innerText(),/Emergency contact: Morgan Example · Friend · 6155550134/);
    await page.evaluate(id=>{close();chart(id);chartTab="Registration";render()},p[0].id);
    assert.match(await page.locator("main").innerText(),/Emergency contact[\s\S]*Morgan Example[\s\S]*Friend[\s\S]*6155550134/);
    assert.deepEqual(errors,[]);
    console.log("Self-registration browser test passed");
  }finally{await browser.close()}
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
