// Registering a new patient from the appointment popup, and the Visit checkout menu position (fictional data only).
// Run: node tests/appointment-registration-browser.cjs (requires Playwright and Chromium).
const {chromium}=require("playwright");
const assert=require("node:assert/strict"),path=require("node:path");
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";process.env.PORT="18893";process.env.OWNER_EMAIL="admin@example.invalid";
const base="http://localhost:18893";
(async()=>{
  const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs");
  await import("../server.mjs");
  const c=(await loadDb({kind:"admin",role:"Administrator",uid:"owner",email:"admin@example.invalid",clinic:"",recordId:""})).clinics[0],id=c.id;
  const before=new Set((await store.query("records",[["coll","patients"]])).map(r=>JSON.parse(r.data).id));
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
  const errors=[];
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000}});
    page.on("pageerror",e=>errors.push(e.message));
    page.on("response",async r=>{if(r.status()>=400&&r.url().includes("/api/"))errors.push(r.status()+" "+(await r.text()).slice(0,200))});
    await page.addInitScript(()=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:admin@example.invalid",refreshToken:"",exp:Date.now()+3600000})));
    await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");
    const shot=async n=>{if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,n+".png")})};
    const setup=await page.evaluate(cid=>{clinicId=cid;if(!activeProviders().length)sc().providers.push({id:"tp",name:"Dr Test",active:true,days:[1,2,3,4,5]});nav("schedule");return {types:activeTypes().length,providers:activeProviders().length}},id);
    assert.ok(setup.types&&setup.providers,JSON.stringify(setup));
    const menu=(await page.locator("#nav-section-workspace .label-nav").allInnerTexts()).map(t=>t.trim());
    assert.equal(menu[menu.indexOf("Rooming & vitals")+1],"Visit checkout");
    assert.equal(await page.evaluate(()=>navGroups.flatMap(g=>g[1]).filter(n=>n[0]==="checkout").length),1);
    await shot("menu");
    // Fill part of the appointment, then register the patient.
    await page.evaluate(()=>appointmentForm());
    const date=await page.evaluate(()=>{let d=new Date();d.setDate(d.getDate()+7);while([0,6].includes(d.getDay()))d.setDate(d.getDate()+1);return d.toLocaleDateString("en-CA")});
    await page.locator("#staffDate").fill(date);await page.locator("#staffDuration").fill("25");await page.locator("#modal-root [name=reason]").fill("New patient visit");
    await page.locator("#staffOverride").check();await page.locator("#staffOverrideTime").fill("18:30");
    await page.locator("#staffPatientSearch").fill("Casey Newperson");await shot("appt-register");
    await page.getByRole("button",{name:"Register new patient"}).click();
    assert.equal(await page.locator("#modal-root [name=name]").inputValue(),"Casey Newperson");
    // Going back keeps the appointment.
    await page.getByRole("button",{name:"Back to appointment"}).click();
    const state=()=>page.evaluate(()=>({date:$("#staffDate").value,duration:$("#staffDuration").value,over:$("#staffOverride").checked,time:$("#staffOverrideTime").value,reason:document.querySelector("#modal-root [name=reason]").value,patient:P($("#staffPatient").value)?.name||""}));
    const kept={date,duration:"25",over:true,time:"18:30",reason:"New patient visit"};
    assert.deepEqual(await state(),{...kept,patient:""});
    await page.locator("#staffPatientSearch").fill("Casey Newperson");
    await page.getByRole("button",{name:"Register new patient"}).click();await shot("appt-register-form");
    const fill=(n,v)=>page.locator("#modal-root [name="+n+"]").fill(v);
    await fill("dob","1990-02-03");await page.locator("#modal-root [name=sexAtBirth]").selectOption("Female");await fill("phone","6155550100");await fill("email","casey@example.invalid");
    await fill("addr1","1 Test Street");await fill("city","Nashville");await fill("zip","37201");
    await page.locator("#modal-root [name=state]").selectOption("TN");
    await page.locator("#modal-root button[type=submit]").click();
    await page.getByText(/Patient registered.*Finish booking the appointment/).waitFor();
    assert.deepEqual(await state(),{...kept,patient:"Casey Newperson"});await shot("appt-returned");
    await page.locator("#modal-root button[type=submit]").click();
    await page.waitForFunction(()=>scoped("appointments").some(a=>a.reason==="New patient visit"));await page.evaluate(()=>EdgeSync.flush());
    const rows=async coll=>(await store.query("records",[["coll",coll]])).map(r=>JSON.parse(r.data));
    const pt=(await rows("patients")).filter(p=>!before.has(p.id)&&p.name==="Casey Newperson");assert.equal(pt.length,1);
    const ap=(await rows("appointments")).find(a=>a.reason==="New patient visit");
    assert.equal(ap.patient,pt[0].id);assert.equal(ap.time,"18:30");assert.equal(ap.duration,25);assert.equal(ap.date,date);
    // Ordinary registration still opens the chart, and editing a booking doesn't offer registration.
    await page.evaluate(()=>patientForm());assert.equal(await page.getByRole("button",{name:"Back to appointment"}).count(),0);
    await page.evaluate(i=>{close();appointmentForm(scoped("appointments").find(a=>a.id===i))},ap.id);assert.equal(await page.getByRole("button",{name:"Register new patient"}).count(),0);
    assert.deepEqual(errors,[]);
    console.log("Appointment registration browser test passed");
  }finally{await browser.close()}
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
