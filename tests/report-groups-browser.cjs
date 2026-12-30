// Reports are grouped, and the unsigned notes report never hides an old note (fictional data only).
// Run: node tests/report-groups-browser.cjs (requires Playwright and Chromium).
const {chromium}=require("playwright"),assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs");
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";process.env.PORT="18898";process.env.OWNER_EMAIL="admin@example.invalid";
const base="http://localhost:18898";
(async()=>{
  const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs");await import("../server.mjs");
  const c=(await loadDb({kind:"admin",role:"Administrator",uid:"owner",email:"admin@example.invalid",clinic:"",recordId:""})).clinics[0],id=c.id;
  const day=n=>new Date(Date.now()-n*864e5).toLocaleDateString("en-CA",{timeZone:"America/Chicago"});
  const rec=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,rid:item.id,clinic:item.clinic||item.id,patient:coll==="patients"?item.id:item.patient||"",data:JSON.stringify(item)}});
  const note=(nid,x)=>rec("notes",{id:nid,clinic:id,patient:"p1",type:"Follow-up",specialty:"Psychiatry",provider:"Dr Ada",status:"Draft",s:"",o:"",a:"",p:"",dx:[],...x});
  await store.commit([rec("clinics",c),rec("patients",{id:"p1",clinic:id,name:"Fictional Patient",dob:"1980-01-01",dx:[],medications:[]}),
    note("old",{date:day(200)}),note("new",{date:day(1),provider:"Dr Bo"}),note("nodate",{date:""}),
    note("signed",{date:day(1),status:"Signed",signedBody:{body:"x",identity:{}},providerSignature:{name:"Dr Ada",at:day(1)}}),note("cosign",{date:day(5),status:"Pending review",signedBody:{body:"x",identity:{}},providerSignature:{name:"Dr Ada",at:day(5)}})]);
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
  try{
    const page=await browser.newPage({viewport:{width:1280,height:1100}}),errors=[];page.on("pageerror",e=>errors.push(e.message));
    const shot=n=>process.env.SHOTS?page.screenshot({path:path.join(process.env.SHOTS,n+".png")}):null;
    await page.addInitScript(()=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:admin@example.invalid",refreshToken:"",exp:Date.now()+3600000})));
    await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");
    await page.evaluate(cid=>{clinicId=cid;nav("reports")},id);
    assert.deepEqual(await page.locator(".report-groups .report-tabs>strong").allInnerTexts(),["Clinical","Practice","Billing & financial"]);
    // Every report belongs to exactly one group, and every one still renders.
    const [grouped,all]=await page.evaluate(()=>[reportGroups.flatMap(g=>g[1]).sort(),Object.keys(reportTitles).sort()]);assert.deepEqual(grouped,all);
    // Employee hours appears only at clinics that use the time clock (tests/time-clock-browser.cjs opens it).
    assert.equal(await page.locator('[data-action="reporttype:timeclock"]').count(),0);
    for(const k of all.filter(k=>k!=="timeclock")){await page.locator('[data-action="reporttype:'+k+'"]').click();assert.equal(await page.locator(".report-heading h2").innerText(),await page.evaluate(k=>reportTitles[k],k))}
    await page.getByRole("button",{name:"Unsigned & unlocked notes"}).click();await shot("unsigned");
    const rows=()=>page.evaluate(()=>reportModel().tables[0].open);
    assert.deepEqual((await rows()).sort(),["new","nodate","old"],"an old note stays listed; signed and co-sign notes are locked");
    assert.match(await page.locator(".report-heading").innerText(),/All dates/);
    // Every frame works on every report; unsigned keeps its own, and says when older notes are left out.
    const frame=async v=>{await page.locator(".report-filter [name=period]").selectOption(v)};
    await frame("last7");assert.deepEqual(await rows(),["new"]);assert.match(await page.locator(".report-heading").innerText(),/2 more unsigned notes are outside/);await frame("all");assert.equal((await rows()).length,3);
    assert.deepEqual(await page.evaluate(()=>["today","week","lastweek","month","lastmonth","quarter","lastquarter","year","lastyear","last7","next30"].map(k=>Object.values(frameDates(k,"2026-02-15")).join("/"))),["2026-02-15/2026-02-15","2026-02-15/2026-02-21","2026-02-08/2026-02-14","2026-02-01/2026-02-28","2026-01-01/2026-01-31","2026-01-01/2026-03-31","2025-10-01/2025-12-31","2026-01-01/2026-12-31","2025-01-01/2025-12-31","2026-02-09/2026-02-15","2026-02-15/2026-03-16"]);
    await page.locator('[data-action="reporttype:clinical"]').click();assert.equal(await page.locator(".report-filter [name=period]").inputValue(),"last30");
    // Employee hours appears only at clinics that use the time clock (tests/time-clock-browser.cjs opens it).
    assert.equal(await page.locator('[data-action="reporttype:timeclock"]').count(),0);
    for(const k of all.filter(k=>k!=="timeclock")){await page.locator('[data-action="reporttype:'+k+'"]').click();for(const f of ["all","lastyear","month"]){await frame(f);assert.equal(await page.locator(".report-filter [name=period]").inputValue(),f,k+" "+f)}}
    await page.locator('[data-action="reporttype:clinical"]').click();await page.locator(".report-filter [name=from]").fill(day(6));await page.locator(".report-filter [name=to]").fill(day(4));assert.equal(await page.locator(".report-filter [name=period]").inputValue(),"custom");
    await page.getByRole("button",{name:"Apply filters"}).click();assert.equal(await page.evaluate(()=>reportData().ns.map(n=>n.id).join()),"cosign");await shot("frames");
    await page.locator('[data-action="reporttype:unsigned"]').click();await frame("all");
    assert.equal(await page.locator(".report-kpis .stat").nth(2).locator("strong,.value,b").first().innerText().catch(()=>""),"200 days");
    assert.deepEqual(await page.evaluate(()=>reportModel().visuals[0].items),[["0\u20132 days",1],["3\u20137 days",0],["8\u201314 days",0],["15+ days",1],["No service date",1]]);
    assert.equal(await page.locator(".report-tabs").filter({hasText:"Billing & financial"}).getByRole("button",{name:"Inventory expenses"}).count(),1);
    await page.locator('.report-filter [name=provider]').selectOption("Dr Bo");await page.getByRole("button",{name:"Apply filters"}).click();assert.deepEqual(await rows(),["new"]);
    const [dl]=await Promise.all([page.waitForEvent("download"),page.getByRole("button",{name:"Export report CSV"}).click()]);assert.match(fs.readFileSync(await dl.path(),"utf8"),/Unsigned & unlocked notes[\s\S]*Fictional Patient/);
    await page.getByRole("button",{name:"Open note"}).click();await page.waitForFunction(()=>page==="composer"&&noteDraft?.id==="new");
    assert.equal(await page.evaluate(()=>db_ref().notes.length),5,"opening never creates a note");
    // Saved staff permissions are not widened: the new report is off until granted.
    const access=await page.evaluate(()=>{let u={role:"Clinician",access:{grants:[],reportAccess:{view:["clinical"],export:["clinical"]}}};normalizeReportAccess(u);return u.access.reportAccess.view});assert.deepEqual(access,["clinical"]);
    // The two inventory report windows use the same menu.
    await page.evaluate(()=>nav("inventory"));await page.getByRole("button",{name:"Inventory & dispensing reports"}).click();await page.locator("#inv-audit-frame").selectOption("all");await page.locator("#inv-audit-message").getByText("All dates").waitFor();
    await page.locator("#inv-audit-frame").selectOption("lastmonth");assert.equal(await page.locator("#inv-audit-from").inputValue(),await page.evaluate(()=>frameDates("lastmonth").from));await page.evaluate(()=>close());
    await page.getByRole("button",{name:"Inventory expenses"}).click();await page.locator("dialog [data-frame]").selectOption("lastquarter");assert.equal(await page.locator("dialog [data-to]").inputValue(),await page.evaluate(()=>frameDates("lastquarter").to));await page.locator("dialog [data-close]").click();
    await page.setViewportSize({width:390,height:900});await page.evaluate(()=>nav("reports"));assert.ok(await page.locator(".report-groups").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    assert.deepEqual(errors,[]);console.log("Report groups and unsigned notes report passed.");
  }finally{await browser.close()}
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
