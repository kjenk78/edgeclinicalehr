// Bulk supply, vial preparation and dispensing a prepared vial (fictional data only) against the real server.
// Run: node tests/vial-preparation-browser.cjs (requires Playwright and Chromium).
const {chromium}=require("playwright");
const assert=require("node:assert/strict"),path=require("node:path");
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";process.env.PORT="18892";process.env.OWNER_EMAIL="admin@example.invalid";
const base="http://localhost:18892";
(async()=>{
  const {store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs"),{verifyIdToken}=await import("../lib/identity.mjs");
  await import("../server.mjs");
  const c=(await loadDb({kind:"admin",role:"Administrator",uid:"owner",email:"admin@example.invalid",clinic:"",recordId:""})).clinics[0],id=c.id,at=new Date().toISOString();
  const today=new Date().toLocaleDateString("en-CA",{timeZone:"America/Chicago"});
  const rec=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,rid:item.id,clinic:coll==="clinics"?item.id:item.clinic,patient:coll==="patients"?item.id:item.patient||"",data:JSON.stringify(item)}});
  const clin=await verifyIdToken("mock:clinician@example.invalid");
  await store.commit([
    rec("clinics",{...c,name:"MedWoRx Test Clinic"}),
    rec("staff",{id:"fclin",clinic:id,name:"Dr Test Clinician",role:"Clinician",email:"clinician@example.invalid",access:{status:"Active",grants:[]}}),
    {coll:"users",id:clin.uid,fields:{email:clin.email,kind:"staff",role:"Clinician",clinic:id,recordId:"fclin",status:"Active"}},
    rec("patients",{id:"fp1",clinic:id,name:"Test Patient",dob:"1980-01-01",ins:"Self pay",dx:[],meds:[],medications:[],vaccines:[]}),
    rec("notes",{id:"fn1",clinic:id,patient:"fp1",date:today,provider:"Dr Test Clinician",type:"Follow-up",status:"Draft",dx:[],addenda:[],supervisorSignatures:[],reviewRequests:[]}),
    rec("stockItems",{id:"fph",clinic:id,name:"Phentermine hydrochloride",strength:"37.5 mg",unit:"Tablet",reorder:200}),
    rec("stockLots",{id:"fbot",clinic:id,item:"fph",number:"TEST-BULK",expiry:"2099-01-31",quarantine:false}),
    rec("stockMoves",{id:"frec",clinic:id,lot:"fbot",kind:"Received",delta:3000,reason:"Test invoice",at}),
    rec("stockItems",{id:"fgone",clinic:id,name:"Empty test item",strength:"Test",unit:"Tablet",reorder:0}),
    rec("stockLots",{id:"fgl",clinic:id,item:"fgone",number:"TEST-EMPTY",expiry:"2099-01-31",quarantine:false}),
    rec("stockMoves",{id:"fgr",clinic:id,lot:"fgl",kind:"Received",delta:5,reason:"Test invoice",at}),
    rec("stockMoves",{id:"fgo",clinic:id,lot:"fgl",kind:"Count adjustment",delta:-5,reason:"Test",at}),
    rec("stockItems",{id:"fsem",clinic:id,name:"Semaglutide",strength:"2.4mg prefilled syringes x 4 (5mg/ml)",unit:"Syringe",compounded:true,reorder:0}),
    ...["TEST-265216565","TEST-3266561"].flatMap((number,k)=>[rec("stockLots",{id:"fsl"+k,clinic:id,item:"fsem",number,expiry:new Date(Date.now()+20*864e5).toISOString().slice(0,10),quarantine:false}),rec("stockMoves",{id:"fsr"+k,clinic:id,lot:"fsl"+k,kind:"Received",delta:1,reason:"Test invoice",at})])
  ]);
  const balance=async lot=>(await store.query("records",[["clinic",id],["coll","stockMoves"]])).map(r=>JSON.parse(r.data)).filter(m=>m.lot===lot).reduce((a,m)=>a+m.delta,0);
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
  const errors=[];
  const open=async email=>{
    const ctx=await browser.newContext({viewport:{width:1440,height:1000}}),page=await ctx.newPage();
    page.on("pageerror",e=>errors.push(e.message));
    page.on("response",async r=>{if(r.status()>=400&&r.url().includes("/api/"))errors.push(r.status()+" "+r.url()+" "+(await r.text()).slice(0,200))});
    await page.addInitScript(e=>sessionStorage.setItem("edge-session",JSON.stringify({idToken:"mock:"+e,refreshToken:"",exp:Date.now()+3600000})),email);
    await page.goto(base+"/app");await page.waitForFunction(()=>typeof window.db_ref==="function");
    await page.evaluate(cid=>{if(clinicId!==cid)clinicId=cid},id);return page;
  };
  const shot=async(p,n)=>{if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,n+".png")})};
  try{
    let page=await open("admin@example.invalid");
    const flush=()=>page.evaluate(()=>EdgeSync.flush()),submit=()=>page.locator("#modal-root button[type=submit]").click();
    await page.evaluate(()=>nav("inventory"));
    // Items with nothing on hand are hidden, but can be shown, searched and filtered. Every action button fits.
    const cat=page.locator("table").first(),fits=()=>cat.evaluate(t=>t.parentElement.scrollWidth<=t.parentElement.clientWidth+1);
    assert.ok(!(await cat.innerText()).includes("Empty test item"));assert.ok(await fits(),"stock table fits without scrolling");await shot(page,"catalog");
    await page.getByText("1 item with no stock hidden.").getByRole("button",{name:"Show"}).click();
    assert.ok((await cat.innerText()).includes("Empty test item"));
    await page.getByText("1 item with no stock shown.").getByRole("button",{name:"Hide"}).click();
    await page.locator("#stockFilter").selectOption("Low stock");assert.ok((await cat.innerText()).includes("Empty test item"));
    await page.locator("#stockFilter").selectOption("All");
    await page.evaluate(()=>{stockSearch="empty test";render()});assert.ok((await cat.innerText()).includes("Empty test item"));
    await page.evaluate(()=>{stockSearch="";render()});
    await page.getByRole("button",{name:"Move to bulk"}).click();await submit();
    assert.equal(await page.evaluate(()=>stockLot("fbot")&&stockAvailable(stockLot("fbot"))),false,"bulk bottle is not dispensable");
    await flush();
    await page.getByRole("tab",{name:/Bulk supply/}).waitFor();
    await page.getByRole("button",{name:"Prepare vials"}).click();
    assert.equal(await page.locator("#modal-root [name=size]").inputValue(),"45");
    await page.locator("#modal-root [name=vials]").fill("67");
    assert.match(await page.locator("#vialMath").innerText(),/only 3000 are in bulk\. The most you can fill is 66/);
    await page.locator("#modal-root [name=vials]").fill("10");
    assert.match(await page.locator("#vialMath").innerText(),/10 vials × 45 = 450 Tablets\. 2550 will be left in bulk/);
    await page.locator("#modal-root [name=staff]").selectOption({index:1});
    await page.locator("#modal-root [name=confirmed]").check();await shot(page,"vial-prep");await submit();
    await page.getByText("10 vials ready to dispense. 2550 Tablets left in bulk.").waitFor();await flush();
    assert.equal(await balance("fbot"),2550);
    const vial=await page.evaluate(()=>scoped("stockLots").find(l=>l.prep));
    assert.equal(vial.number,"TEST-BULK");assert.equal(await balance(vial.id),450);
    assert.equal(await page.evaluate(()=>itemAvailable(stockItem("fph"))),450);
    await page.getByText("Print labels for these vials?").waitFor();await page.evaluate(()=>close());
    await shot(page,"vial-ready");
    await page.getByRole("tab",{name:/Bulk supply/}).click();await shot(page,"vial-bulk");
    assert.match(await page.locator("table").first().innerText(),/2550 Tablet[\s\S]*10 × 45-count/);
    // Undo one vial.
    await page.getByRole("button",{name:"Undo vials"}).click();
    await page.locator("#modal-root [name=vials]").fill("1");await page.locator("#modal-root [name=reason]").fill("Test correction");await page.locator("#modal-root [name=confirmed]").check();await submit();await flush();
    assert.equal(await balance("fbot"),2595);assert.equal(await balance(vial.id),405);
    // Receiving the same lot number again goes to the bottle, not the vials.
    await page.evaluate(()=>stockReceiveForm("fph"));
    for(const [k,v] of Object.entries({number:"TEST-BULK",expiry:"2099-01-31",quantity:"1000",supplier:"Test supplier",invoice:"Test PO"}))await page.locator("#modal-root [name="+k+"]").fill(v);
    await page.locator("#modal-root [name=confirmed]").check();await submit();await flush();
    assert.equal(await balance("fbot"),3595);assert.equal(await balance(vial.id),405);
    await shot(page,"vial-detail");await page.context().close();
    // The clinician sees only the vials and dispenses one.
    page=await open("clinician@example.invalid");
    await page.evaluate(()=>openClinicalEncounter(scoped("notes").find(n=>n.id==="fn1")));
    await page.evaluate(()=>dispenseSelect());
    const opts=(await page.locator("#modal-root [name=lot] option").allInnerTexts()).filter(o=>/Phentermine/.test(o));
    assert.equal(opts.length,1);assert.match(opts[0],/TEST-BULK · 45-count vials/);
    await page.evaluate(()=>{close();stockDispenseItem("fph")});
    const qty=page.locator("#modal-root [name=quantity]");await page.waitForFunction(()=>document.querySelector("#modal-root [name=quantity]")?.value==="45");
    await qty.fill("30");assert.equal(await qty.evaluate(e=>e.checkValidity()),false,"part of a vial is refused");await qty.fill("45");
    for(const [k,v] of Object.entries({dose:"37.5 mg",route:"Oral",frequency:"Take 1 tablet by mouth every morning",indication:"Weight management"}))await page.locator("#modal-root [name="+k+"]").fill(v);
    await page.locator("#modal-root [name=dispensedById]").selectOption("fclin");
    for(const b of await page.locator("#modal-root input[type=checkbox]").all())await b.check();
    await shot(page,"vial-dispense");await page.locator("#modal-root button[type=submit]").click();
    await page.waitForFunction(()=>scoped("dispenses").length===1);await page.evaluate(()=>EdgeSync.flush());
    const d=JSON.parse((await store.query("records",[["clinic",id],["coll","dispenses"]]))[0].data);
    assert.equal(d.quantity,45);assert.equal(d.lotNumber,"TEST-BULK");
    assert.equal(await balance(vial.id),360);assert.equal(await balance("fbot"),3595);
    const charge=(await store.query("records",[["clinic",id],["coll","patientCharges"]])).map(r=>JSON.parse(r.data)).find(x=>x.dispenseId===d.id);
    assert.equal(charge?.amount,6500,"45-count price is charged");
    assert.deepEqual(errors,[]);
    console.log("Vial preparation browser test passed");
  }finally{await browser.close()}
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
